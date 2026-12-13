import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  char,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * All money is stored as integer minor units (halalas / cents) to avoid
 * floating-point rounding. Every tenant-owned table carries `org_id`, and every
 * query in the services filters on it.
 */

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const roleEnum = pgEnum('role', ['owner', 'member']);
export const invoiceStatusEnum = pgEnum('invoice_status', [
  'draft',
  'open',
  'paid',
  'partially_refunded',
  'refunded',
  'void',
]);
export const paymentStatusEnum = pgEnum('payment_status', [
  'pending',
  'succeeded',
  'failed',
  'partially_refunded',
  'refunded',
]);
export const providerEnum = pgEnum('payment_provider', ['stripe', 'demo']);
export const refundStatusEnum = pgEnum('refund_status', ['pending', 'succeeded', 'failed']);

export const organizations = pgTable('organizations', {
  id: id(),
  name: text('name').notNull(),
  vatNumber: text('vat_number'),
  address: text('address'),
  currency: char('currency', { length: 3 }).notNull().default('SAR'),
  invoicePrefix: text('invoice_prefix').notNull().default('INV'),
  invoiceSeq: integer('invoice_seq').notNull().default(0),
  createdAt: createdAt(),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    role: roleEnum('role').notNull().default('member'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_email_unique').on(sql`lower(${t.email})`)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // A family groups one login's rotated tokens; reuse of a rotated token revokes the family.
    familyId: uuid('family_id').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    replacedById: uuid('replaced_by_id'),
    createdAt: createdAt(),
  },
  (t) => [index('refresh_tokens_family_idx').on(t.familyId)],
);

export const customers = pgTable(
  'customers',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    email: text('email'),
    phone: text('phone'),
    vatNumber: text('vat_number'),
    createdAt: createdAt(),
  },
  (t) => [index('customers_org_idx').on(t.orgId, t.createdAt)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    number: text('number').notNull(),
    status: invoiceStatusEnum('status').notNull().default('draft'),
    currency: char('currency', { length: 3 }).notNull(),
    issueDate: date('issue_date').notNull(),
    dueDate: date('due_date').notNull(),
    notes: text('notes'),
    subtotal: integer('subtotal').notNull(),
    taxTotal: integer('tax_total').notNull(),
    total: integer('total').notNull(),
    amountPaid: integer('amount_paid').notNull().default(0),
    amountRefunded: integer('amount_refunded').notNull().default(0),
    publicToken: text('public_token').notNull().unique(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('invoices_org_number_unique').on(t.orgId, t.number),
    index('invoices_org_status_idx').on(t.orgId, t.status, t.createdAt),
  ],
);

export const invoiceItems = pgTable('invoice_items', {
  id: id(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  description: text('description').notNull(),
  quantity: integer('quantity').notNull(),
  unitPrice: integer('unit_price').notNull(),
  taxRateBps: integer('tax_rate_bps').notNull(), // 1500 = 15%
  lineSubtotal: integer('line_subtotal').notNull(),
  lineTax: integer('line_tax').notNull(),
});

export const paymentLinks = pgTable(
  'payment_links',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    amount: integer('amount').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    slug: text('slug').notNull().unique(),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index('payment_links_org_idx').on(t.orgId, t.createdAt)],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    paymentLinkId: uuid('payment_link_id').references(() => paymentLinks.id, { onDelete: 'set null' }),
    provider: providerEnum('provider').notNull(),
    providerSessionId: text('provider_session_id').notNull().unique(),
    providerPaymentId: text('provider_payment_id'),
    status: paymentStatusEnum('status').notNull().default('pending'),
    amount: integer('amount').notNull(),
    amountRefunded: integer('amount_refunded').notNull().default(0),
    currency: char('currency', { length: 3 }).notNull(),
    customerEmail: text('customer_email'),
    cardBrand: text('card_brand'),
    cardLast4: text('card_last4'),
    succeededAt: timestamp('succeeded_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('payments_org_idx').on(t.orgId, t.createdAt), index('payments_invoice_idx').on(t.invoiceId)],
);

export const refunds = pgTable(
  'refunds',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    reason: text('reason'),
    status: refundStatusEnum('status').notNull().default('pending'),
    providerRefundId: text('provider_refund_id').unique(),
    idempotencyKey: text('idempotency_key'),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('refunds_org_idem_unique').on(t.orgId, t.idempotencyKey)],
);

/** Every provider event is recorded once; a duplicate delivery hits the primary key and is skipped. */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    provider: providerEnum('provider').notNull(),
    eventId: text('event_id').notNull(),
    type: text('type').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })],
);

export const activities = pgTable(
  'activities',
  {
    id: id(),
    orgId: uuid('org_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'cascade' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('activities_invoice_idx').on(t.invoiceId, t.createdAt), index('activities_org_idx').on(t.orgId, t.createdAt)],
);

export const invoicesRelations = relations(invoices, ({ one, many }) => ({
  customer: one(customers, { fields: [invoices.customerId], references: [customers.id] }),
  items: many(invoiceItems),
  payments: many(payments),
}));
export const invoiceItemsRelations = relations(invoiceItems, ({ one }) => ({
  invoice: one(invoices, { fields: [invoiceItems.invoiceId], references: [invoices.id] }),
}));
export const paymentsRelations = relations(payments, ({ one, many }) => ({
  invoice: one(invoices, { fields: [payments.invoiceId], references: [invoices.id] }),
  paymentLink: one(paymentLinks, { fields: [payments.paymentLinkId], references: [paymentLinks.id] }),
  refunds: many(refunds),
}));
export const refundsRelations = relations(refunds, ({ one }) => ({
  payment: one(payments, { fields: [refunds.paymentId], references: [payments.id] }),
}));
export const customersRelations = relations(customers, ({ many }) => ({ invoices: many(invoices) }));
