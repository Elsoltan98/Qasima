import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { computeTotals } from '../common/money.js';
import * as s from './schema.js';

/**
 * Seeds a demo merchant with six months of believable history.
 * Sign in with demo@qasima.app / demo-password-2026.
 * Running it again replaces the demo merchant and leaves other accounts alone.
 */
const DEMO_EMAIL = 'demo@qasima.app';
const DEMO_PASSWORD = 'demo-password-2026';

let seed = 42;
const rnd = () => {
  seed = (seed * 1_103_515_245 + 12_345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const token = () => randomBytes(24).toString('base64url');

const CUSTOMERS = [
  ['Nakhla Hospitality Group', 'accounts@nakhla.example', '300112233400003'],
  ['Rawda Co-working', 'finance@rawda.example', null],
  ['Bayt Al Qahwa Events', 'hello@baytevents.example', '310998877600003'],
  ['Sara Alqahtani', 'sara.q@example.com', null],
  ['Diriyah Book Café', 'orders@diriyahbooks.example', '311223344500003'],
  ['Faisal Alotaibi', 'faisal.o@example.com', null],
  ['Najd Design Studio', 'studio@najd.example', '312345678900003'],
  ['Layla Alharbi', 'layla.h@example.com', null],
] as const;

const PRODUCTS: [string, number][] = [
  ['Ethiopia Guji, 1 kg', 16_500],
  ['House espresso blend, 1 kg', 12_500],
  ['Colombia Huila decaf, 500 g', 9_800],
  ['Cold brew concentrate, 5 L', 21_000],
  ['Barista training, half day', 85_000],
  ['Espresso machine service', 45_000],
  ['Event coffee bar, per hour', 60_000],
  ['Paper cups 8 oz, box of 1,000', 18_000],
];

async function main() {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool, { schema: s, casing: 'snake_case' });

  const existing = await db.query.users.findFirst({ where: sql`lower(${s.users.email}) = ${DEMO_EMAIL}` });
  if (existing) await db.delete(s.organizations).where(eq(s.organizations.id, existing.orgId));

  const [org] = await db
    .insert(s.organizations)
    .values({ name: 'Qahwa & Co.', vatNumber: '310122393500003', address: 'King Fahd Road, Al Olaya, Riyadh 12212', currency: 'SAR' })
    .returning();
  const [owner] = await db
    .insert(s.users)
    .values({ orgId: org.id, email: DEMO_EMAIL, name: 'Abdelhamid', passwordHash: await bcrypt.hash(DEMO_PASSWORD, 12), role: 'owner' })
    .returning();

  const customers = await db
    .insert(s.customers)
    .values(CUSTOMERS.map(([name, email, vat], i) => ({ orgId: org.id, name, email, vatNumber: vat, createdAt: new Date(Date.now() - (185 - i) * DAY) })))
    .returning();

  let seq = 0;
  const now = Date.now();
  // Oldest first, so invoice numbers follow issue dates as they would in real life.
  const ages = Array.from({ length: 84 }, () => Math.floor(Math.pow(rnd(), 1.25) * 175) + 1).sort((a, b) => b - a);
  for (const daysAgo of ages) {
    const issued = new Date(now - daysAgo * DAY);
    const due = new Date(issued.getTime() + pick([7, 14, 30]) * DAY);
    const customer = pick(customers);
    const lines = Array.from({ length: 1 + Math.floor(rnd() * 3) }, () => {
      const [description, unitPrice] = pick(PRODUCTS);
      return { description, unitPrice, quantity: 1 + Math.floor(rnd() * 4), taxRateBps: 1500 };
    });
    const t = computeTotals(lines);

    // Older invoices are mostly settled; recent ones are a mix.
    const roll = rnd();
    const payDelay = Math.floor(rnd() * 10) * DAY + Math.floor(rnd() * 8) * 3_600_000;
    const payable = issued.getTime() + payDelay < now - 3_600_000;
    const status: (typeof s.invoiceStatusEnum.enumValues)[number] =
      daysAgo < 4 && roll < 0.35 ? 'draft'
      : payable && (roll < 0.62 || (daysAgo > 30 && roll < 0.85)) ? 'paid'
      : roll < 0.9 ? 'open'
      : payable && roll < 0.95 ? 'partially_refunded'
      : 'void';

    seq += 1;
    const paidAt = ['paid', 'partially_refunded'].includes(status)
      ? new Date(issued.getTime() + payDelay)
      : null;
    const refunded = status === 'partially_refunded' ? Math.round(t.total * 0.3) : 0;

    const [inv] = await db
      .insert(s.invoices)
      .values({
        orgId: org.id,
        customerId: customer.id,
        number: `INV-${String(seq).padStart(5, '0')}`,
        status,
        currency: 'SAR',
        issueDate: isoDay(issued),
        dueDate: isoDay(due),
        subtotal: t.subtotal,
        taxTotal: t.taxTotal,
        total: t.total,
        amountPaid: paidAt ? t.total : 0,
        amountRefunded: refunded,
        publicToken: token(),
        sentAt: status === 'draft' ? null : issued,
        paidAt,
        voidedAt: status === 'void' ? new Date(issued.getTime() + DAY) : null,
        createdAt: issued,
        updatedAt: paidAt ?? issued,
      })
      .returning();
    await db.insert(s.invoiceItems).values(t.lines.map((l) => ({ ...l, invoiceId: inv.id })));
    await db.insert(s.activities).values([
      { orgId: org.id, invoiceId: inv.id, actorUserId: owner.id, type: 'invoice.created', createdAt: issued },
      ...(status !== 'draft' ? [{ orgId: org.id, invoiceId: inv.id, actorUserId: owner.id, type: 'invoice.sent', createdAt: new Date(issued.getTime() + 60_000) }] : []),
    ]);

    if (paidAt) {
      const brand = pick(['visa', 'mastercard', 'mada', 'visa']);
      const [payment] = await db
        .insert(s.payments)
        .values({
          orgId: org.id,
          invoiceId: inv.id,
          provider: 'demo',
          providerSessionId: `demo_cs_seed_${inv.id}`,
          providerPaymentId: `demo_pi_seed_${inv.id}`,
          status: refunded ? 'partially_refunded' : 'succeeded',
          amount: t.total,
          amountRefunded: refunded,
          currency: 'SAR',
          customerEmail: customer.email,
          cardBrand: brand,
          cardLast4: String(1000 + Math.floor(rnd() * 9000)),
          succeededAt: paidAt,
          createdAt: paidAt,
        })
        .returning();
      await db.insert(s.activities).values([
        { orgId: org.id, invoiceId: inv.id, paymentId: payment.id, type: 'payment.succeeded', data: { amount: t.total }, createdAt: paidAt },
        { orgId: org.id, invoiceId: inv.id, type: 'invoice.paid', createdAt: paidAt },
      ]);
      if (refunded) {
        const at = new Date(Math.min(paidAt.getTime() + 2 * DAY, now - 60_000));
        await db.insert(s.refunds).values({
          orgId: org.id,
          paymentId: payment.id,
          amount: refunded,
          reason: 'Part of the order arrived damaged',
          status: 'succeeded',
          providerRefundId: `demo_re_seed_${inv.id}`,
          createdById: owner.id,
          createdAt: at,
        });
        await db.insert(s.activities).values({ orgId: org.id, invoiceId: inv.id, paymentId: payment.id, type: 'refund.succeeded', data: { amount: refunded }, createdAt: at });
      }
    }
  }
  await db.update(s.organizations).set({ invoiceSeq: seq }).where(eq(s.organizations.id, org.id));

  const links = await db
    .insert(s.paymentLinks)
    .values([
      { orgId: org.id, title: 'Home brewing workshop', description: 'Saturday, 2 hours, beans included', amount: 25_000, currency: 'SAR', slug: 'brew-workshop' },
      { orgId: org.id, title: 'Monthly beans subscription', description: '2 × 250 g, roasted to order', amount: 14_900, currency: 'SAR', slug: 'beans-monthly' },
      { orgId: org.id, title: 'Gift card', amount: 10_000, currency: 'SAR', slug: 'gift-card-100', active: false },
    ])
    .returning();
  for (let i = 0; i < 34; i++) {
    const link = pick(links.slice(0, 2));
    const at = new Date(now - Math.floor(rnd() * 120) * DAY - Math.floor(rnd() * 10) * 3_600_000);
    await db.insert(s.payments).values({
      orgId: org.id,
      paymentLinkId: link.id,
      provider: 'demo',
      providerSessionId: `demo_cs_seed_link_${i}_${link.id}`,
      providerPaymentId: `demo_pi_seed_link_${i}`,
      status: 'succeeded',
      amount: link.amount,
      currency: 'SAR',
      customerEmail: `guest${i}@example.com`,
      cardBrand: pick(['visa', 'mada', 'mastercard']),
      cardLast4: String(1000 + Math.floor(rnd() * 9000)),
      succeededAt: at,
      createdAt: at,
    });
  }

  await pool.end();
  console.log(`Seeded "${org.name}". Sign in with ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
}

await main();
