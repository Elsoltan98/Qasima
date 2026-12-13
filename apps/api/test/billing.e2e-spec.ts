import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PaymentsService } from '../src/payments/payments.service.js';
import { createApp, invoiceBody, resetDatabase, signUp } from './helpers.js';

describe('invoices, payments and refunds', () => {
  let app: INestApplication;
  let shop: Awaited<ReturnType<typeof signUp>>;
  let customerId: string;

  beforeAll(async () => {
    await resetDatabase();
    app = await createApp();
    shop = await signUp(app, { businessName: 'Qahwa & Co.' });
    const c = await shop.post('/customers', { name: 'Noura Alharbi', email: 'noura@example.test' }).expect(201);
    customerId = c.body.id;
  });
  afterAll(() => app.close());

  /** Creates and sends an invoice, then pays it through the demo checkout. */
  async function paidInvoice() {
    const inv = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    await shop.post(`/invoices/${inv.body.id}/send`).expect(200);
    const checkout = await request(app.getHttpServer()).post(`/public/invoices/${inv.body.publicToken}/checkout`).expect(200);
    const sessionId = checkout.body.url.split('/').pop();
    const done = await request(app.getHttpServer())
      .post(`/public/demo-checkout/${sessionId}/complete`)
      .send({ cardNumber: '4242 4242 4242 4242', email: 'noura@example.test' })
      .expect(200);
    expect(done.body.outcome).toBe('succeeded');
    const detail = await shop.get(`/invoices/${inv.body.id}`).expect(200);
    return { invoice: detail.body, payment: detail.body.payments[0], sessionId };
  }

  it('computes totals in minor units and numbers invoices per merchant', async () => {
    const a = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    const b = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    expect(a.body).toMatchObject({ subtotal: 34_999, taxTotal: 5_250, total: 40_249, status: 'draft', currency: 'SAR' });
    expect([a.body.number, b.body.number]).toEqual(['INV-00001', 'INV-00002']);
  });

  it('gives concurrent creates distinct, gapless numbers', async () => {
    const before = (await shop.get('/invoices?pageSize=100').expect(200)).body.total;
    const results = await Promise.all(Array.from({ length: 8 }, () => shop.post('/invoices', invoiceBody(customerId))));
    const numbers = results.map((r) => Number(r.body.number.split('-')[1])).sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(8);
    expect(numbers[7] - numbers[0]).toBe(7);
    expect(numbers[0]).toBe(before + 1);
  });

  it('validates input', async () => {
    const res = await shop.post('/invoices', { ...invoiceBody(customerId), dueDate: '2026-11-01', items: [] }).expect(400);
    expect(res.body.message.join(' ')).toMatch(/dueDate|items/);
  });

  it('keeps drafts private and editable; sent invoices are locked', async () => {
    const inv = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    await request(app.getHttpServer()).get(`/public/invoices/${inv.body.publicToken}`).expect(404);
    await shop.put(`/invoices/${inv.body.id}`, { ...invoiceBody(customerId), items: [{ description: 'One', quantity: 1, unitPrice: 10 }] }).expect(200);
    await shop.post(`/invoices/${inv.body.id}/send`).expect(200);
    const pub = await request(app.getHttpServer()).get(`/public/invoices/${inv.body.publicToken}`).expect(200);
    expect(pub.body).toMatchObject({ total: 1_150, amountDue: 1_150, status: 'open', merchant: { name: 'Qahwa & Co.' } });
    expect(pub.body).not.toHaveProperty('orgId');
    await shop.put(`/invoices/${inv.body.id}`, invoiceBody(customerId)).expect(409);
  });

  it('isolates merchants from each other', async () => {
    const other = await signUp(app, { businessName: 'Someone Else' });
    const inv = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    await other.get(`/invoices/${inv.body.id}`).expect(404);
    await other.post(`/invoices/${inv.body.id}/void`).expect(404);
    await other.get(`/customers/${customerId}`).expect(404);
    await other.post('/invoices', invoiceBody(customerId)).expect(400); // can't bill another merchant's customer
    const list = await other.get('/invoices').expect(200);
    expect(list.body.total).toBe(0);
  });

  it('marks an invoice paid when checkout completes and records the card', async () => {
    const { invoice, payment } = await paidInvoice();
    expect(invoice).toMatchObject({ status: 'paid', amountPaid: 40_249 });
    expect(payment).toMatchObject({ status: 'succeeded', cardBrand: 'visa', cardLast4: '4242' });
    expect(invoice.timeline.map((t: { type: string }) => t.type)).toEqual(
      expect.arrayContaining(['invoice.created', 'invoice.sent', 'payment.succeeded', 'invoice.paid']),
    );
    // A paid invoice can't be paid again.
    await request(app.getHttpServer()).post(`/public/invoices/${invoice.publicToken}/checkout`).expect(409);
  });

  it('processes a redelivered webhook event exactly once', async () => {
    const inv = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    await shop.post(`/invoices/${inv.body.id}/send`).expect(200);
    const checkout = await request(app.getHttpServer()).post(`/public/invoices/${inv.body.publicToken}/checkout`).expect(200);
    const sessionId = checkout.body.url.split('/').pop();

    const payments = app.get(PaymentsService);
    const event = {
      id: 'evt_duplicate_1',
      type: 'checkout.completed' as const,
      sessionId,
      providerPaymentId: 'pi_dup',
    };
    const results = await Promise.all([payments.handleEvent('demo', event), payments.handleEvent('demo', event)]);
    expect(results.map((r) => r.status).sort()).toEqual(['duplicate', 'processed']);
    const after = await shop.get(`/invoices/${inv.body.id}`).expect(200);
    expect(after.body.amountPaid).toBe(40_249); // not doubled
  });

  it('declines the test decline card without touching the invoice', async () => {
    const inv = await shop.post('/invoices', invoiceBody(customerId)).expect(201);
    await shop.post(`/invoices/${inv.body.id}/send`).expect(200);
    const checkout = await request(app.getHttpServer()).post(`/public/invoices/${inv.body.publicToken}/checkout`).expect(200);
    const res = await request(app.getHttpServer())
      .post(`/public/demo-checkout/${checkout.body.url.split('/').pop()}/complete`)
      .send({ cardNumber: '4000 0000 0000 0002' })
      .expect(200);
    expect(res.body.outcome).toBe('declined');
    const after = await shop.get(`/invoices/${inv.body.id}`).expect(200);
    expect(after.body).toMatchObject({ status: 'open', amountPaid: 0 });
  });

  it('refunds partially, then fully, and never beyond the payment', async () => {
    const { invoice, payment } = await paidInvoice();
    await shop.post(`/payments/${payment.id}/refunds`, { amount: '100.00', reason: 'Damaged bag' }).expect(201);
    let detail = (await shop.get(`/invoices/${invoice.id}`).expect(200)).body;
    expect(detail).toMatchObject({ status: 'partially_refunded', amountRefunded: 10_000 });

    const over = await shop.post(`/payments/${payment.id}/refunds`, { amount: '400.00' }).expect(400);
    expect(over.body.message).toMatch(/up to 302\.49/);

    await shop.post(`/payments/${payment.id}/refunds`, { amount: '302.49' }).expect(201);
    detail = (await shop.get(`/invoices/${invoice.id}`).expect(200)).body;
    expect(detail).toMatchObject({ status: 'refunded', amountRefunded: 40_249 });
    expect(detail.payments[0]).toMatchObject({ status: 'refunded', amountRefunded: 40_249 });
  });

  it('treats a repeated Idempotency-Key as the same refund, even when requests race', async () => {
    const { payment } = await paidInvoice();
    const send = () => shop.post(`/payments/${payment.id}/refunds`, { amount: 50 }).set('Idempotency-Key', 'refund-abc');
    const [a, b] = await Promise.all([send(), send()]);
    expect(a.body.id).toBe(b.body.id);
    const list = await shop.get('/payments').expect(200);
    const p = list.body.items.find((x: { id: string }) => x.id === payment.id);
    expect(p.amountRefunded).toBe(5_000);
  });

  it('won’t void an invoice that has payments', async () => {
    const { invoice } = await paidInvoice();
    await shop.post(`/invoices/${invoice.id}/void`).expect(409);
  });

  it('serves a PDF with the tax-invoice QR when a VAT number is set', async () => {
    await shop.patch('/organization', { vatNumber: '310122393500003', address: 'King Fahd Rd, Riyadh' }).expect(200);
    const { invoice } = await paidInvoice();
    const pdf = await shop.get(`/invoices/${invoice.id}/pdf`).buffer(true).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('collects through a payment link and reports it on the dashboard', async () => {
    const link = await shop.post('/payment-links', { title: 'Cupping session', amount: 75 }).expect(201);
    const pub = await request(app.getHttpServer()).get(`/public/links/${link.body.slug}`).expect(200);
    expect(pub.body).toMatchObject({ title: 'Cupping session', amount: 7_500, active: true });
    const checkout = await request(app.getHttpServer()).post(`/public/links/${link.body.slug}/checkout`).send({ email: 'x@example.test' }).expect(200);
    await request(app.getHttpServer())
      .post(`/public/demo-checkout/${checkout.body.url.split('/').pop()}/complete`)
      .send({ cardNumber: '5555 5555 5555 4444' })
      .expect(200);
    const links = await shop.get('/payment-links').expect(200);
    expect(links.body[0]).toMatchObject({ paidCount: 1, collected: 7_500 });

    await shop.patch(`/payment-links/${link.body.id}`, { active: false }).expect(200);
    await request(app.getHttpServer()).post(`/public/links/${link.body.slug}/checkout`).send({}).expect(409);

    const customers = await shop.get('/customers').expect(200);
    expect(customers.body.items[0]).toMatchObject({ name: 'Noura Alharbi' });
    expect(customers.body.items[0].invoiceCount).toBeGreaterThan(5);

    const dash = await shop.get('/dashboard?days=30').expect(200);
    expect(dash.body.collected).toBeGreaterThan(0);
    expect(dash.body.series).toHaveLength(30);
    const today = dash.body.series.at(-1);
    expect(today.amount).toBe(today.invoices + today.links);
    expect(today.links).toBeGreaterThanOrEqual(7_500);
    expect(dash.body.months).toHaveLength(6);
    expect(dash.body.months.at(-1).amount).toBeGreaterThan(0);
    const byStatus = Object.fromEntries(dash.body.statusBreakdown.map((s: { status: string; count: number }) => [s.status, s.count]));
    expect(byStatus.paid).toBeGreaterThan(0);
    expect(byStatus.draft).toBeGreaterThan(0);
  });
});
