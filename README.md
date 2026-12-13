# Qasima

Invoices and payment links for small businesses. A merchant writes an invoice, sends the customer a link, the customer pays by card, and the invoice marks itself paid. Payment links cover things sold again and again (a workshop, a subscription) with no invoice at all.

Built for merchants in Saudi Arabia: SAR by default, 15% VAT per line, and tax invoices that carry the ZATCA simplified-invoice QR code.

![Overview](docs/screenshots/overview.png)

| Invoice, paid | Customer pay page (mobile) |
| --- | --- |
| ![Invoice](docs/screenshots/invoice-paid.png) | ![Pay page](docs/screenshots/pay-page-mobile.png) |

## What it does

- **Invoices**: line items with per-line VAT, drafts you can edit, sending locks the invoice and creates a private payment link. Statuses are draft, awaiting payment, overdue, paid, partly refunded, refunded and void, and each invoice keeps a full history.
- **Card payments** through Stripe Checkout, confirmed by signed webhooks. A built-in demo processor runs the same pipeline without Stripe keys, so the hosted demo works end to end.
- **Refunds**: full or partial, from the invoice or the payments list, and safe to retry.
- **Payment links**: fixed-price links you can turn on and off, with a running count of what each one collected.
- **Tax invoice PDF** with the seller's VAT number and a TLV QR code (KSA e-invoicing phase 1).
- **Overview**: what came in, what's outstanding, who to chase, and your best customers.
- **Multi-tenant**: every merchant's data is isolated, with owner and member roles.

## Stack

| | |
| --- | --- |
| API | NestJS 12, TypeScript, Drizzle ORM, PostgreSQL 16, Zod validation, Swagger |
| Web | Next.js 16 (App Router), React 19, TanStack Query, React Hook Form, Tailwind CSS 4 |
| Payments | Stripe Checkout and webhooks, behind a provider interface |
| Quality | Vitest unit and e2e tests on a real Postgres, oxlint, GitHub Actions CI |
| Ops | Docker Compose, multi-stage Dockerfiles, migrations on boot |

```
apps/
  api/   NestJS REST API          → http://localhost:4000  (docs at /docs)
  web/   Next.js merchant app     → http://localhost:3001
```

## Engineering decisions

**Money is integers.** Every amount is stored in minor units (halalas/cents). VAT is computed per line and rounded half-up, then summed, which is how a tax invoice is expected to add up. See `apps/api/src/common/money.ts`.

**Webhooks are processed exactly once.** Each provider event id is inserted into `webhook_events` in the same transaction that applies its effect. A redelivery hits the primary key and becomes a no-op; a crash halfway rolls both back so the provider's retry is clean. A test fires the same event twice concurrently and checks the invoice is only paid once.

**Refunds can't overshoot, and retries can't double-refund.** A refund first reserves its amount as `pending` under a row lock, then calls the provider outside the transaction, then settles. Pending refunds count against the refundable balance. An `Idempotency-Key` header makes retries return the original refund, including when two identical requests race.

**Invoice numbers are gapless per merchant.** The counter lives on the organization row and is incremented with `UPDATE … RETURNING` inside the invoice transaction, so concurrent creates serialise on the row lock. Tested with 8 parallel creates.

**Tenancy is enforced in every query.** The access token carries the merchant id; every service query filters on `org_id`, and e2e tests check that one merchant can't read, change or bill against another's records.

**Sessions.** Short-lived JWT access tokens live in memory on the client. Refresh tokens are random, stored hashed, sent only in an httpOnly SameSite=strict cookie, and rotate on every use. Presenting an already-rotated token revokes the whole login (reuse detection). The web app calls the API through a same-origin `/api` proxy, so the cookie stays first-party wherever the two are deployed.

**Payment provider abstraction.** The domain only knows `PaymentProvider` (create checkout, refund, parse webhook into normalised events). Stripe and the demo processor are two implementations; adding Moyasar or Tap means one new class.

**Payers see only what's on the invoice.** Public pages use a random 32-character token rather than the invoice id, drafts aren't reachable, and the response is shaped by hand rather than serialising the database row.

## Run it

With Docker:

```bash
cp .env.example .env          # set POSTGRES_PASSWORD and JWT_SECRET (openssl rand -hex 32)
docker compose up --build
# open http://localhost:3001 and choose "Sign in as Qahwa & Co."
```

Without Docker (Node 22, PostgreSQL 16):

```bash
cd apps/api
cp .env.example .env          # set DATABASE_URL and JWT_SECRET
npm install
npm run db:migrate
npm run db:seed               # demo merchant: demo@qasima.app / demo-password-2026
npm run start:dev             # http://localhost:4000, Swagger at /docs

cd ../web
npm install
npm run dev -- -p 3001        # http://localhost:3001
```

### Using real Stripe test payments

```bash
# apps/api/.env
PAYMENT_PROVIDER=stripe
STRIPE_SECRET_KEY=sk_test_…
STRIPE_WEBHOOK_SECRET=whsec_…   # printed by the command below

stripe listen --forward-to localhost:4000/webhooks/stripe
```

Pay with `4242 4242 4242 4242`; `4000 0000 0000 0002` is declined. The demo processor honours the same two test cards.

## Tests

```bash
cd apps/api
npm test            # unit: VAT arithmetic, ZATCA TLV encoding, Stripe signature checks and event mapping
npm run test:e2e    # e2e on Postgres: auth and token rotation, tenancy, numbering, checkout, webhooks, refunds, PDFs
```

The e2e suite uses `TEST_DATABASE_URL` (default `postgres://localhost:5432/qasima_test`; CI sets it) and rebuilds the schema from the migrations before each file.

## Not built yet

- Sending invoices by email; today the merchant shares the link.
- ZATCA phase 2 (FATOORA integration, XML and cryptographic stamps). The QR follows phase 1.
- Arabic interface and Arabic PDFs.
- Team invitations; the member role exists but users are only created at sign-up.
