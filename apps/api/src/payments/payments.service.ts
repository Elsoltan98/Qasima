import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { logActivity } from '../common/activity.js';
import { InjectDb, type Database, type Tx } from '../db/db.module.js';
import { invoices, paymentLinks, payments, refunds, webhookEvents } from '../db/schema.js';
import { PAYMENT_PROVIDER, type PaymentProvider, type ProviderEvent, type ProviderName } from './provider.js';

type Payment = typeof payments.$inferSelect;
// Drizzle wraps driver errors (sometimes more than once), so walk the cause chain.
const isUniqueViolation = (e: unknown): boolean => {
  for (let err = e as { code?: string; cause?: unknown } | undefined, i = 0; err && i < 5; err = err.cause as typeof err, i++) {
    if (err.code === '23505') return true;
  }
  return false;
};
type Refund = typeof refunds.$inferSelect;

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(PAYMENT_PROVIDER) private readonly provider: PaymentProvider,
    private readonly config: ConfigService,
  ) {}

  get providerName(): ProviderName {
    return this.provider.name;
  }

  // ───────────────────────── Checkout ─────────────────────────

  async checkoutInvoice(publicToken: string) {
    const inv = await this.db.query.invoices.findFirst({
      where: eq(invoices.publicToken, publicToken),
      with: { customer: true },
    });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (inv.status !== 'open') throw new ConflictException(`This invoice is ${inv.status} and can’t be paid`);
    const due = inv.total - inv.amountPaid;
    if (due <= 0) throw new ConflictException('This invoice is already paid');
    const appUrl = this.config.getOrThrow<string>('APP_URL');
    return this.startCheckout({
      orgId: inv.orgId,
      invoiceId: inv.id,
      amount: due,
      currency: inv.currency,
      description: `Invoice ${inv.number}`,
      customerEmail: inv.customer.email,
      successUrl: `${appUrl}/pay/${publicToken}?status=success`,
      cancelUrl: `${appUrl}/pay/${publicToken}?status=cancelled`,
    });
  }

  async checkoutLink(slug: string, customerEmail?: string | null) {
    const link = await this.db.query.paymentLinks.findFirst({ where: eq(paymentLinks.slug, slug) });
    if (!link) throw new NotFoundException('Payment link not found');
    if (!link.active) throw new ConflictException('This payment link is no longer active');
    const appUrl = this.config.getOrThrow<string>('APP_URL');
    return this.startCheckout({
      orgId: link.orgId,
      paymentLinkId: link.id,
      amount: link.amount,
      currency: link.currency,
      description: link.title,
      customerEmail,
      successUrl: `${appUrl}/l/${slug}?status=success`,
      cancelUrl: `${appUrl}/l/${slug}?status=cancelled`,
    });
  }

  private async startCheckout(p: {
    orgId: string;
    invoiceId?: string;
    paymentLinkId?: string;
    amount: number;
    currency: string;
    description: string;
    customerEmail?: string | null;
    successUrl: string;
    cancelUrl: string;
  }) {
    // Record the attempt first so a webhook can never arrive for a payment we don't know about.
    const [payment] = await this.db
      .insert(payments)
      .values({
        orgId: p.orgId,
        invoiceId: p.invoiceId,
        paymentLinkId: p.paymentLinkId,
        provider: this.provider.name,
        providerSessionId: `pending_${crypto.randomUUID()}`,
        amount: p.amount,
        currency: p.currency,
        customerEmail: p.customerEmail ?? null,
      })
      .returning();
    try {
      const session = await this.provider.createCheckout({ ...p, paymentId: payment.id });
      await this.db.update(payments).set({ providerSessionId: session.sessionId }).where(eq(payments.id, payment.id));
      return { url: session.url, paymentId: payment.id };
    } catch (e) {
      this.logger.error(`Checkout failed for payment ${payment.id}: ${(e as Error).message}`);
      await this.db.update(payments).set({ status: 'failed' }).where(eq(payments.id, payment.id));
      throw new ServiceUnavailableException('The payment provider is unavailable; please try again');
    }
  }

  // ───────────────────────── Webhooks ─────────────────────────

  async handleWebhook(rawBody: Buffer, signature: string | undefined) {
    const event = await this.provider.parseWebhook(rawBody, signature);
    return this.handleEvent(this.provider.name, event);
  }

  /**
   * Applies a provider event exactly once. Recording the event id and applying its
   * effects happen in one transaction: a redelivery hits the primary key and is a no-op,
   * and a crash halfway rolls both back so the provider's retry is processed cleanly.
   */
  async handleEvent(provider: ProviderName, event: ProviderEvent): Promise<{ status: 'processed' | 'duplicate' | 'ignored' }> {
    return this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(webhookEvents)
        .values({ provider, eventId: event.id, type: event.type })
        .onConflictDoNothing()
        .returning();
      if (inserted.length === 0) return { status: 'duplicate' as const };

      switch (event.type) {
        case 'checkout.completed':
          await this.onCheckoutCompleted(tx, event);
          return { status: 'processed' as const };
        case 'checkout.failed': {
          const [p] = await tx
            .update(payments)
            .set({ status: 'failed' })
            .where(and(eq(payments.providerSessionId, event.sessionId), eq(payments.status, 'pending')))
            .returning();
          if (p) await logActivity(tx, { orgId: p.orgId, invoiceId: p.invoiceId, paymentId: p.id, type: 'payment.failed' });
          return { status: 'processed' as const };
        }
        case 'refund.updated':
          await this.onRefundUpdated(tx, event);
          return { status: 'processed' as const };
        default:
          return { status: 'ignored' as const };
      }
    });
  }

  private async onCheckoutCompleted(tx: Tx, e: Extract<ProviderEvent, { type: 'checkout.completed' }>) {
    const [payment] = await tx.select().from(payments).where(eq(payments.providerSessionId, e.sessionId)).for('update');
    if (!payment) {
      this.logger.warn(`checkout.completed for unknown session ${e.sessionId}`);
      return;
    }
    if (payment.status !== 'pending') return; // already settled by an earlier event

    await tx
      .update(payments)
      .set({
        status: 'succeeded',
        providerPaymentId: e.providerPaymentId,
        customerEmail: e.customerEmail ?? payment.customerEmail,
        cardBrand: e.cardBrand ?? null,
        cardLast4: e.cardLast4 ?? null,
        succeededAt: new Date(),
      })
      .where(eq(payments.id, payment.id));
    await logActivity(tx, {
      orgId: payment.orgId,
      invoiceId: payment.invoiceId,
      paymentId: payment.id,
      type: 'payment.succeeded',
      data: { amount: payment.amount, cardBrand: e.cardBrand, cardLast4: e.cardLast4 },
    });

    if (payment.invoiceId) {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, payment.invoiceId)).for('update');
      const amountPaid = inv.amountPaid + payment.amount;
      const paid = amountPaid >= inv.total;
      await tx
        .update(invoices)
        .set({
          amountPaid,
          status: paid && inv.status === 'open' ? 'paid' : inv.status,
          paidAt: paid ? new Date() : inv.paidAt,
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, inv.id));
      if (paid) await logActivity(tx, { orgId: inv.orgId, invoiceId: inv.id, type: 'invoice.paid' });
    }
  }

  private async onRefundUpdated(tx: Tx, e: Extract<ProviderEvent, { type: 'refund.updated' }>) {
    // Locks are always taken payment first, then refund (same order as refund()), so the two can't deadlock.
    const [payment] = await tx.select().from(payments).where(eq(payments.providerPaymentId, e.providerPaymentId)).for('update');
    if (!payment) return;
    const [existing] = await tx.select().from(refunds).where(eq(refunds.providerRefundId, e.providerRefundId)).for('update');
    if (existing) {
      if (existing.status === 'pending' && e.status !== 'pending') {
        await tx.update(refunds).set({ status: e.status }).where(eq(refunds.id, existing.id));
        if (e.status === 'succeeded') await this.applyRefund(tx, existing);
      }
      return;
    }
    // A refund issued from the provider's own dashboard: record it so our books match.
    const [created] = await tx
      .insert(refunds)
      .values({
        orgId: payment.orgId,
        paymentId: payment.id,
        amount: e.amount,
        status: e.status,
        providerRefundId: e.providerRefundId,
        reason: 'Issued from the payment provider dashboard',
      })
      .returning();
    if (e.status === 'succeeded') await this.applyRefund(tx, created);
  }

  // ───────────────────────── Refunds ─────────────────────────

  /**
   * Refunds run in two steps so no database lock is held while calling the provider:
   * reserve the amount as a pending refund, call the provider, then settle.
   * Pending refunds count against the refundable balance, so two clicks can't over-refund.
   */
  async refund(
    orgId: string,
    userId: string,
    paymentId: string,
    input: { amount: number; reason?: string | null; idempotencyKey?: string },
  ): Promise<Refund> {
    if (input.idempotencyKey) {
      const prior = await this.db.query.refunds.findFirst({
        where: and(eq(refunds.orgId, orgId), eq(refunds.idempotencyKey, input.idempotencyKey)),
      });
      if (prior) return prior;
    }

    const reserve = () => this.db.transaction(async (tx) => {
      const [payment] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.orgId, orgId), eq(payments.id, paymentId)))
        .for('update');
      if (!payment) throw new NotFoundException('Payment not found');
      if (!['succeeded', 'partially_refunded'].includes(payment.status) || !payment.providerPaymentId) {
        throw new ConflictException('Only successful payments can be refunded');
      }
      const [{ pending }] = await tx
        .select({ pending: sql<number>`coalesce(sum(${refunds.amount}), 0)::int` })
        .from(refunds)
        .where(and(eq(refunds.paymentId, paymentId), eq(refunds.status, 'pending')));
      const refundable = payment.amount - payment.amountRefunded - pending;
      if (input.amount <= 0 || input.amount > refundable) {
        throw new BadRequestException(`You can refund up to ${(refundable / 100).toFixed(2)} ${payment.currency}`);
      }
      const [r] = await tx
        .insert(refunds)
        .values({
          orgId,
          paymentId,
          amount: input.amount,
          reason: input.reason ?? null,
          idempotencyKey: input.idempotencyKey ?? null,
          createdById: userId,
        })
        .returning();
      await logActivity(tx, {
        orgId,
        invoiceId: payment.invoiceId,
        paymentId,
        actorUserId: userId,
        type: 'refund.created',
        data: { amount: input.amount, reason: input.reason },
      });
      return { refund: r, payment };
    });

    let reserved: Awaited<ReturnType<typeof reserve>>;
    try {
      reserved = await reserve();
    } catch (e) {
      // Two requests raced with the same Idempotency-Key: the loser returns the winner's refund.
      if (input.idempotencyKey && isUniqueViolation(e)) {
        const prior = await this.db.query.refunds.findFirst({
          where: and(eq(refunds.orgId, orgId), eq(refunds.idempotencyKey, input.idempotencyKey)),
        });
        if (prior) return prior;
      }
      throw e;
    }

    let result: { providerRefundId: string; status: 'pending' | 'succeeded' | 'failed' };
    try {
      result = await this.provider.refund({
        refundId: reserved.refund.id,
        providerPaymentId: reserved.payment.providerPaymentId!,
        amount: input.amount,
        reason: input.reason,
      });
    } catch (e) {
      this.logger.error(`Refund ${reserved.refund.id} failed at provider: ${(e as Error).message}`);
      await this.db.update(refunds).set({ status: 'failed' }).where(eq(refunds.id, reserved.refund.id));
      throw new ServiceUnavailableException('The payment provider rejected the refund; nothing was refunded');
    }

    return this.db.transaction(async (tx) => {
      // Payment first, then refund: the same lock order as reserve() and the webhook handler.
      await tx.select({ id: payments.id }).from(payments).where(eq(payments.id, reserved.payment.id)).for('update');
      const [r] = await tx.select().from(refunds).where(eq(refunds.id, reserved.refund.id)).for('update');
      // A webhook may already have settled it while we waited for the provider's response.
      if (r.status !== 'pending') return r;
      const [updated] = await tx
        .update(refunds)
        .set({ providerRefundId: result.providerRefundId, status: result.status })
        .where(eq(refunds.id, r.id))
        .returning();
      if (result.status === 'succeeded') await this.applyRefund(tx, updated);
      return updated;
    });
  }

  private async applyRefund(tx: Tx, refund: Refund) {
    const [payment] = await tx.select().from(payments).where(eq(payments.id, refund.paymentId)).for('update');
    const amountRefunded = payment.amountRefunded + refund.amount;
    await tx
      .update(payments)
      .set({ amountRefunded, status: amountRefunded >= payment.amount ? 'refunded' : 'partially_refunded' })
      .where(eq(payments.id, payment.id));
    await logActivity(tx, {
      orgId: refund.orgId,
      invoiceId: payment.invoiceId,
      paymentId: payment.id,
      type: 'refund.succeeded',
      data: { amount: refund.amount },
    });
    if (payment.invoiceId) {
      const [inv] = await tx.select().from(invoices).where(eq(invoices.id, payment.invoiceId)).for('update');
      const invRefunded = inv.amountRefunded + refund.amount;
      await tx
        .update(invoices)
        .set({
          amountRefunded: invRefunded,
          status: invRefunded >= inv.amountPaid ? 'refunded' : 'partially_refunded',
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, inv.id));
    }
  }

  // ───────────────────────── Queries ─────────────────────────

  async list(orgId: string, q: { page: number; pageSize: number; status?: Payment['status'] }) {
    const where = and(eq(payments.orgId, orgId), q.status ? eq(payments.status, q.status) : inArray(payments.status, ['succeeded', 'partially_refunded', 'refunded', 'failed']));
    const [items, [{ total }]] = await Promise.all([
      this.db.query.payments.findMany({
        where,
        orderBy: desc(payments.createdAt),
        limit: q.pageSize,
        offset: (q.page - 1) * q.pageSize,
        with: {
          invoice: { columns: { id: true, number: true } },
          paymentLink: { columns: { id: true, title: true } },
          refunds: true,
        },
      }),
      this.db.select({ total: count() }).from(payments).where(where),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  async demoSession(sessionId: string) {
    const p = await this.db.query.payments.findFirst({
      where: and(eq(payments.providerSessionId, sessionId), eq(payments.provider, 'demo')),
      with: { invoice: { columns: { number: true, publicToken: true } }, paymentLink: { columns: { title: true, slug: true } } },
    });
    if (!p) throw new NotFoundException('Checkout session not found');
    const org = await this.db.query.organizations.findFirst({ where: (o, { eq: e }) => e(o.id, p.orgId) });
    const appUrl = this.config.getOrThrow<string>('APP_URL');
    const back = p.invoice ? `${appUrl}/pay/${p.invoice.publicToken}` : `${appUrl}/l/${p.paymentLink?.slug}`;
    return {
      status: p.status,
      amount: p.amount,
      currency: p.currency,
      description: p.invoice ? `Invoice ${p.invoice.number}` : p.paymentLink?.title,
      merchant: org?.name,
      customerEmail: p.customerEmail,
      successUrl: `${back}?status=success`,
      cancelUrl: `${back}?status=cancelled`,
    };
  }
}
