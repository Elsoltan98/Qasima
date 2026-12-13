/**
 * The rest of the app only knows this interface. Stripe is the production
 * implementation; the demo provider lets the hosted demo take "payments"
 * without real keys while exercising exactly the same webhook pipeline.
 */
export const PAYMENT_PROVIDER = Symbol('PAYMENT_PROVIDER');

export type ProviderName = 'stripe' | 'demo';

export interface CheckoutRequest {
  paymentId: string;
  amount: number; // minor units
  currency: string;
  description: string;
  customerEmail?: string | null;
  successUrl: string;
  cancelUrl: string;
}

export interface RefundRequest {
  refundId: string;
  providerPaymentId: string;
  amount: number;
  reason?: string | null;
}

/** Provider events normalised to what the domain cares about. */
export type ProviderEvent =
  | {
      id: string;
      type: 'checkout.completed';
      sessionId: string;
      providerPaymentId: string;
      customerEmail?: string | null;
      cardBrand?: string | null;
      cardLast4?: string | null;
    }
  | { id: string; type: 'checkout.failed'; sessionId: string }
  | {
      id: string;
      type: 'refund.updated';
      providerRefundId: string;
      providerPaymentId: string;
      amount: number;
      status: 'pending' | 'succeeded' | 'failed';
    }
  | { id: string; type: 'ignored'; providerType: string };

export interface PaymentProvider {
  readonly name: ProviderName;
  createCheckout(req: CheckoutRequest): Promise<{ sessionId: string; url: string }>;
  refund(req: RefundRequest): Promise<{ providerRefundId: string; status: 'pending' | 'succeeded' | 'failed' }>;
  /** Verifies the signature and normalises the event. Throws on a bad signature. */
  parseWebhook(rawBody: Buffer, signature: string | undefined): Promise<ProviderEvent>;
}
