import { z } from 'zod';
import { moneyInput, pagination } from '../common/zod.js';

const isoDate = z.iso.date();

export const lineSchema = z.object({
  description: z.string().trim().min(1).max(200),
  quantity: z.coerce.number().int().min(1).max(100_000),
  unitPrice: moneyInput, // major units in, minor units out
  taxRatePercent: z.coerce.number().min(0).max(100).default(15),
});

export const invoiceSchema = z
  .object({
    customerId: z.uuid(),
    issueDate: isoDate,
    dueDate: isoDate,
    notes: z.string().trim().max(1000).nullable().optional(),
    items: z.array(lineSchema).min(1, 'Add at least one line').max(100),
  })
  .refine((v) => v.dueDate >= v.issueDate, { path: ['dueDate'], message: 'Due date can’t be before the issue date' });
export type InvoiceDto = z.infer<typeof invoiceSchema>;

export const listInvoicesSchema = z.object({
  status: z.enum(['draft', 'open', 'paid', 'partially_refunded', 'refunded', 'void', 'overdue']).optional(),
  customerId: z.uuid().optional(),
  search: z.string().trim().max(100).optional(),
  ...pagination,
});
export type ListInvoicesQuery = z.infer<typeof listInvoicesSchema>;
