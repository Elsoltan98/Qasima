import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, count, desc, eq, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import { logActivity } from '../common/activity.js';
import { computeTotals } from '../common/money.js';
import { escapeLike } from '../common/sql.js';
import { InjectDb, type Database, type Tx } from '../db/db.module.js';
import { activities, customers, invoiceItems, invoices, organizations, payments } from '../db/schema.js';
import type { InvoiceDto, ListInvoicesQuery } from './invoices.schemas.js';

const today = () => new Date().toISOString().slice(0, 10);

@Injectable()
export class InvoicesService {
  constructor(@InjectDb() private readonly db: Database) {}

  async list(orgId: string, q: ListInvoicesQuery) {
    const statusFilter =
      q.status === 'overdue'
        ? and(eq(invoices.status, 'open'), lt(invoices.dueDate, today()))
        : q.status
          ? eq(invoices.status, q.status)
          : undefined;
    const search = q.search ? `%${escapeLike(q.search)}%` : undefined;
    const where = and(
      eq(invoices.orgId, orgId),
      statusFilter,
      q.customerId ? eq(invoices.customerId, q.customerId) : undefined,
      search ? or(ilike(invoices.number, search), ilike(customers.name, search)) : undefined,
    );
    const [items, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: invoices.id,
          number: invoices.number,
          status: invoices.status,
          currency: invoices.currency,
          issueDate: invoices.issueDate,
          dueDate: invoices.dueDate,
          total: invoices.total,
          amountPaid: invoices.amountPaid,
          amountRefunded: invoices.amountRefunded,
          customer: { id: customers.id, name: customers.name, email: customers.email },
          createdAt: invoices.createdAt,
        })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(where)
        .orderBy(desc(invoices.createdAt))
        .limit(q.pageSize)
        .offset((q.page - 1) * q.pageSize),
      this.db
        .select({ total: count() })
        .from(invoices)
        .innerJoin(customers, eq(customers.id, invoices.customerId))
        .where(where),
    ]);
    return { items, total, page: q.page, pageSize: q.pageSize };
  }

  async get(orgId: string, id: string) {
    const invoice = await this.db.query.invoices.findFirst({
      where: and(eq(invoices.orgId, orgId), eq(invoices.id, id)),
      with: {
        customer: true,
        items: { orderBy: asc(invoiceItems.position) },
        payments: { orderBy: desc(payments.createdAt), with: { refunds: true } },
      },
    });
    if (!invoice) throw new NotFoundException('Invoice not found');
    const timeline = await this.db.query.activities.findMany({
      where: and(eq(activities.orgId, orgId), eq(activities.invoiceId, id)),
      orderBy: asc(activities.createdAt),
    });
    return { ...invoice, timeline };
  }

  async create(orgId: string, userId: string, dto: InvoiceDto) {
    return this.db.transaction(async (tx) => {
      await this.assertCustomer(tx, orgId, dto.customerId);
      const totals = this.totals(dto);
      // Atomic per-merchant counter: the row lock serialises concurrent creates, so numbers never collide or skip.
      const [org] = await tx
        .update(organizations)
        .set({ invoiceSeq: sql`${organizations.invoiceSeq} + 1` })
        .where(eq(organizations.id, orgId))
        .returning({ seq: organizations.invoiceSeq, prefix: organizations.invoicePrefix, currency: organizations.currency });
      const [invoice] = await tx
        .insert(invoices)
        .values({
          orgId,
          customerId: dto.customerId,
          number: `${org.prefix}-${String(org.seq).padStart(5, '0')}`,
          currency: org.currency,
          issueDate: dto.issueDate,
          dueDate: dto.dueDate,
          notes: dto.notes ?? null,
          subtotal: totals.subtotal,
          taxTotal: totals.taxTotal,
          total: totals.total,
          publicToken: randomBytes(24).toString('base64url'),
        })
        .returning();
      await tx.insert(invoiceItems).values(totals.lines.map((l) => ({ ...l, invoiceId: invoice.id })));
      await logActivity(tx, { orgId, invoiceId: invoice.id, actorUserId: userId, type: 'invoice.created', data: { total: invoice.total } });
      return invoice;
    });
  }

  async update(orgId: string, userId: string, id: string, dto: InvoiceDto) {
    return this.db.transaction(async (tx) => {
      const existing = await this.lockInvoice(tx, orgId, id);
      if (existing.status !== 'draft') throw new ConflictException('Only draft invoices can be edited');
      await this.assertCustomer(tx, orgId, dto.customerId);
      const totals = this.totals(dto);
      const [invoice] = await tx
        .update(invoices)
        .set({
          customerId: dto.customerId,
          issueDate: dto.issueDate,
          dueDate: dto.dueDate,
          notes: dto.notes ?? null,
          subtotal: totals.subtotal,
          taxTotal: totals.taxTotal,
          total: totals.total,
          updatedAt: new Date(),
        })
        .where(eq(invoices.id, id))
        .returning();
      await tx.delete(invoiceItems).where(eq(invoiceItems.invoiceId, id));
      await tx.insert(invoiceItems).values(totals.lines.map((l) => ({ ...l, invoiceId: id })));
      await logActivity(tx, { orgId, invoiceId: id, actorUserId: userId, type: 'invoice.updated' });
      return invoice;
    });
  }

  /** Finalises a draft: it becomes payable through its public link and can no longer be edited. */
  async send(orgId: string, userId: string, id: string) {
    return this.db.transaction(async (tx) => {
      const inv = await this.lockInvoice(tx, orgId, id);
      if (inv.status !== 'draft') throw new ConflictException(`Invoice is already ${inv.status}`);
      if (inv.total <= 0) throw new BadRequestException('An invoice must have a total above zero');
      const [updated] = await tx
        .update(invoices)
        .set({ status: 'open', sentAt: new Date(), updatedAt: new Date() })
        .where(eq(invoices.id, id))
        .returning();
      await logActivity(tx, { orgId, invoiceId: id, actorUserId: userId, type: 'invoice.sent' });
      return updated;
    });
  }

  async void(orgId: string, userId: string, id: string) {
    return this.db.transaction(async (tx) => {
      const inv = await this.lockInvoice(tx, orgId, id);
      if (!['draft', 'open'].includes(inv.status)) throw new ConflictException(`A ${inv.status} invoice can’t be voided`);
      const [{ pending }] = await tx
        .select({ pending: count() })
        .from(payments)
        .where(and(eq(payments.invoiceId, id), inArray(payments.status, ['succeeded', 'partially_refunded'])));
      if (pending > 0) throw new ConflictException('This invoice has payments; refund them instead');
      const [updated] = await tx
        .update(invoices)
        .set({ status: 'void', voidedAt: new Date(), updatedAt: new Date() })
        .where(eq(invoices.id, id))
        .returning();
      await logActivity(tx, { orgId, invoiceId: id, actorUserId: userId, type: 'invoice.voided' });
      return updated;
    });
  }

  async remove(orgId: string, id: string) {
    const inv = await this.db.query.invoices.findFirst({ where: and(eq(invoices.orgId, orgId), eq(invoices.id, id)) });
    if (!inv) throw new NotFoundException('Invoice not found');
    if (inv.status !== 'draft') throw new ConflictException('Only drafts can be deleted; void the invoice instead');
    await this.db.delete(invoices).where(eq(invoices.id, id));
  }

  private totals(dto: InvoiceDto) {
    return computeTotals(
      dto.items.map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        taxRateBps: Math.round(i.taxRatePercent * 100),
      })),
    );
  }

  private async assertCustomer(tx: Tx, orgId: string, customerId: string) {
    const c = await tx.query.customers.findFirst({ where: and(eq(customers.orgId, orgId), eq(customers.id, customerId)) });
    if (!c) throw new BadRequestException('Customer not found');
  }

  private async lockInvoice(tx: Tx, orgId: string, id: string) {
    const [inv] = await tx
      .select()
      .from(invoices)
      .where(and(eq(invoices.orgId, orgId), eq(invoices.id, id)))
      .for('update');
    if (!inv) throw new NotFoundException('Invoice not found');
    return inv;
  }
}
