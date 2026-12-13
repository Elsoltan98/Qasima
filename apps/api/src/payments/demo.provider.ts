import { BadRequestException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { CheckoutRequest, PaymentProvider, ProviderEvent, RefundRequest } from './provider.js';

const rid = (prefix: string) => `${prefix}_${randomBytes(12).toString('hex')}`;

/**
 * A stand-in for a card processor so the hosted demo works without real keys.
 * Its checkout page lives in the web app; completing it produces the same
 * normalised events a Stripe webhook would, through the same handler.
 */
export class DemoProvider implements PaymentProvider {
  readonly name = 'demo' as const;

  constructor(private readonly appUrl: string) {}

  async createCheckout(_req: CheckoutRequest) {
    const sessionId = rid('demo_cs');
    return { sessionId, url: `${this.appUrl}/demo-checkout/${sessionId}` };
  }

  async refund(_req: RefundRequest) {
    return { providerRefundId: rid('demo_re'), status: 'succeeded' as const };
  }

  async parseWebhook(): Promise<ProviderEvent> {
    throw new BadRequestException('The demo provider does not receive webhooks');
  }

  /** Builds the event the demo checkout page triggers. Card 4000 0000 0000 0002 declines, like Stripe's test card. */
  completionEvent(sessionId: string, cardNumber: string, email: string | null): ProviderEvent {
    const digits = cardNumber.replace(/\D/g, '');
    if (digits === '4000000000000002') return { id: rid('evt_demo'), type: 'checkout.failed', sessionId };
    return {
      id: rid('evt_demo'),
      type: 'checkout.completed',
      sessionId,
      providerPaymentId: rid('demo_pi'),
      customerEmail: email,
      cardBrand: digits.startsWith('5') ? 'mastercard' : digits.startsWith('4') ? 'visa' : 'mada',
      cardLast4: digits.slice(-4) || null,
    };
  }
}
