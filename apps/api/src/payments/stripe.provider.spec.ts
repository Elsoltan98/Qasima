import Stripe from 'stripe';
import { StripeProvider } from './stripe.provider.js';

const SECRET = 'whsec_test_secret';

function signed(event: object) {
  const payload = JSON.stringify(event);
  const header = Stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  return { body: Buffer.from(payload), header };
}

describe('StripeProvider.parseWebhook', () => {
  const stripe = new Stripe('sk_test_dummy');
  vi.spyOn(stripe.paymentIntents, 'retrieve').mockResolvedValue({
    latest_charge: { payment_method_details: { card: { brand: 'visa', last4: '4242' } } },
  } as never);
  const provider = new StripeProvider(stripe, SECRET);

  it('rejects a payload whose signature does not match', async () => {
    const { header } = signed({ id: 'evt_1', type: 'checkout.session.completed', data: { object: {} } });
    await expect(provider.parseWebhook(Buffer.from('{"tampered":true}'), header)).rejects.toThrow(/Invalid Stripe signature/);
    await expect(provider.parseWebhook(Buffer.from('{}'), undefined)).rejects.toThrow(/Invalid Stripe signature/);
  });

  it('normalises a paid checkout session, with card details', async () => {
    const { body, header } = signed({
      id: 'evt_2',
      object: 'event',
      type: 'checkout.session.completed',
      data: {
        object: {
          id: 'cs_test_1',
          object: 'checkout.session',
          payment_status: 'paid',
          payment_intent: 'pi_1',
          customer_details: { email: 'payer@example.test' },
        },
      },
    });
    await expect(provider.parseWebhook(body, header)).resolves.toEqual({
      id: 'evt_2',
      type: 'checkout.completed',
      sessionId: 'cs_test_1',
      providerPaymentId: 'pi_1',
      customerEmail: 'payer@example.test',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
  });

  it('ignores a completed session that is not paid yet (async methods)', async () => {
    const { body, header } = signed({
      id: 'evt_3',
      type: 'checkout.session.completed',
      data: { object: { id: 'cs_2', payment_status: 'unpaid' } },
    });
    await expect(provider.parseWebhook(body, header)).resolves.toMatchObject({ type: 'ignored' });
  });

  it('maps refund events and statuses', async () => {
    const { body, header } = signed({
      id: 'evt_4',
      type: 'refund.updated',
      data: { object: { id: 're_1', amount: 500, status: 'succeeded', payment_intent: 'pi_1' } },
    });
    await expect(provider.parseWebhook(body, header)).resolves.toEqual({
      id: 'evt_4',
      type: 'refund.updated',
      providerRefundId: 're_1',
      providerPaymentId: 'pi_1',
      amount: 500,
      status: 'succeeded',
    });
  });

  it('maps expired sessions to a failed checkout', async () => {
    const { body, header } = signed({ id: 'evt_5', type: 'checkout.session.expired', data: { object: { id: 'cs_3' } } });
    await expect(provider.parseWebhook(body, header)).resolves.toEqual({ id: 'evt_5', type: 'checkout.failed', sessionId: 'cs_3' });
  });
});
