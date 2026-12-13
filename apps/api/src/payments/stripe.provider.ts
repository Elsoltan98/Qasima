import { BadRequestException, Logger } from '@nestjs/common';
import Stripe from 'stripe';
import type { CheckoutRequest, PaymentProvider, ProviderEvent, RefundRequest } from './provider.js';

const refundStatus = (s: string | null | undefined): 'pending' | 'succeeded' | 'failed' =>
  s === 'succeeded' ? 'succeeded' : s === 'failed' || s === 'canceled' ? 'failed' : 'pending';

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === 'string' ? v : (v?.id ?? ''));

export class StripeProvider implements PaymentProvider {
  readonly name = 'stripe' as const;
  private readonly logger = new Logger(StripeProvider.name);

  constructor(
    private readonly stripe: Stripe,
    private readonly webhookSecret: string,
  ) {}

  async createCheckout(req: CheckoutRequest) {
    const session = await this.stripe.checkout.sessions.create(
      {
        mode: 'payment',
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: req.currency.toLowerCase(),
              unit_amount: req.amount,
              product_data: { name: req.description },
            },
          },
        ],
        customer_email: req.customerEmail ?? undefined,
        client_reference_id: req.paymentId,
        metadata: { paymentId: req.paymentId },
        payment_intent_data: { metadata: { paymentId: req.paymentId } },
        success_url: req.successUrl,
        cancel_url: req.cancelUrl,
      },
      // Retrying the same payment never opens a second session.
      { idempotencyKey: `checkout_${req.paymentId}` },
    );
    if (!session.url) throw new Error('Stripe did not return a checkout URL');
    return { sessionId: session.id, url: session.url };
  }

  async refund(req: RefundRequest) {
    const refund = await this.stripe.refunds.create(
      { payment_intent: req.providerPaymentId, amount: req.amount, metadata: { refundId: req.refundId } },
      { idempotencyKey: `refund_${req.refundId}` },
    );
    return { providerRefundId: refund.id, status: refundStatus(refund.status) };
  }

  async parseWebhook(rawBody: Buffer, signature: string | undefined): Promise<ProviderEvent> {
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signature ?? '', this.webhookSecret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature');
    }

    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded': {
        const s = event.data.object;
        if (s.payment_status !== 'paid') return { id: event.id, type: 'ignored', providerType: event.type };
        const paymentIntentId = idOf(s.payment_intent);
        const card = await this.cardDetails(paymentIntentId);
        return {
          id: event.id,
          type: 'checkout.completed',
          sessionId: s.id,
          providerPaymentId: paymentIntentId,
          customerEmail: s.customer_details?.email ?? null,
          ...card,
        };
      }
      case 'checkout.session.expired':
      case 'checkout.session.async_payment_failed':
        return { id: event.id, type: 'checkout.failed', sessionId: event.data.object.id };
      case 'refund.created':
      case 'refund.updated':
      case 'refund.failed': {
        const r = event.data.object;
        return {
          id: event.id,
          type: 'refund.updated',
          providerRefundId: r.id,
          providerPaymentId: idOf(r.payment_intent),
          amount: r.amount,
          status: refundStatus(r.status),
        };
      }
      default:
        return { id: event.id, type: 'ignored', providerType: event.type };
    }
  }

  /** Best effort: card brand and last 4 are nice to show, never worth failing a webhook over. */
  private async cardDetails(paymentIntentId: string) {
    try {
      const pi = await this.stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] });
      const charge = pi.latest_charge as Stripe.Charge | null;
      const card = charge?.payment_method_details?.card;
      return { cardBrand: card?.brand ?? null, cardLast4: card?.last4 ?? null };
    } catch (e) {
      this.logger.warn(`Could not load card details for ${paymentIntentId}: ${(e as Error).message}`);
      return { cardBrand: null, cardLast4: null };
    }
  }
}
