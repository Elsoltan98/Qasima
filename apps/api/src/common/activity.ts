import type { Database, Tx } from '../db/db.module.js';
import { activities } from '../db/schema.js';

export type ActivityType =
  | 'invoice.created'
  | 'invoice.updated'
  | 'invoice.sent'
  | 'invoice.voided'
  | 'invoice.paid'
  | 'payment.succeeded'
  | 'payment.failed'
  | 'refund.created'
  | 'refund.succeeded';

export async function logActivity(
  db: Database | Tx,
  entry: {
    orgId: string;
    type: ActivityType;
    invoiceId?: string | null;
    paymentId?: string | null;
    actorUserId?: string | null;
    data?: Record<string, unknown>;
  },
) {
  await db.insert(activities).values({ ...entry, data: entry.data ?? {} });
}
