export type InvoiceStatus = "draft" | "open" | "paid" | "partially_refunded" | "refunded" | "void";
export type PaymentStatus = "pending" | "succeeded" | "failed" | "partially_refunded" | "refunded";

export interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  vatNumber: string | null;
  createdAt: string;
  invoiceCount?: number;
  totalBilled?: number;
}

export interface InvoiceItem {
  id?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRateBps: number;
  lineSubtotal: number;
  lineTax?: number;
}

export interface Refund {
  id: string;
  amount: number;
  reason: string | null;
  status: "pending" | "succeeded" | "failed";
  createdAt: string;
}

export interface Payment {
  id: string;
  status: PaymentStatus;
  amount: number;
  amountRefunded: number;
  currency: string;
  customerEmail: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  succeededAt: string | null;
  createdAt: string;
  refunds: Refund[];
  invoice?: { id: string; number: string } | null;
  paymentLink?: { id?: string; title: string } | null;
}

export interface Activity {
  id: string;
  type: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface Invoice {
  id: string;
  number: string;
  status: InvoiceStatus;
  currency: string;
  issueDate: string;
  dueDate: string;
  notes: string | null;
  subtotal: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  amountRefunded: number;
  publicToken: string;
  sentAt: string | null;
  paidAt: string | null;
  createdAt: string;
  customer: Customer;
  items: InvoiceItem[];
  payments: Payment[];
  timeline: Activity[];
}

export interface InvoiceRow {
  id: string;
  number: string;
  status: InvoiceStatus;
  currency: string;
  issueDate: string;
  dueDate: string;
  total: number;
  amountPaid: number;
  amountRefunded: number;
  customer: { id: string; name: string; email: string | null };
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Organization {
  id: string;
  name: string;
  vatNumber: string | null;
  address: string | null;
  currency: string;
  invoicePrefix: string;
}

export interface PaymentLink {
  id: string;
  title: string;
  description: string | null;
  amount: number;
  currency: string;
  slug: string;
  active: boolean;
  paidCount: number;
  collected: number;
  createdAt: string;
}
