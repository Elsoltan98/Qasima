import clsx from "clsx";
import { date, money } from "@/lib/format";
import type { InvoiceItem, InvoiceStatus } from "@/lib/types";
import { Stamp } from "./stamp";

export interface PaperInvoice {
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
  paidAt?: string | null;
  items: InvoiceItem[];
  customer: { name: string; email?: string | null; vatNumber?: string | null };
  merchant: { name: string; vatNumber?: string | null; address?: string | null };
}

/** The invoice as a sheet of paper: what the customer receives, shared by the merchant view and the pay page. */
export function InvoicePaper({ inv, overdue, animateStamp, className }: { inv: PaperInvoice; overdue?: boolean; animateStamp?: boolean; className?: string }) {
  const stamp =
    inv.status === "paid" ? "paid" : inv.status === "void" ? "void" : inv.status === "refunded" || inv.status === "partially_refunded" ? "refunded" : overdue ? "overdue" : inv.status === "draft" ? "draft" : null;
  const due = Math.max(inv.total - inv.amountPaid, 0);

  return (
    <article
      className={clsx(
        "relative overflow-hidden rounded-[var(--radius-sheet)] bg-paper px-6 py-8 shadow-[0_1px_0_#e3e6ee,0_24px_48px_-28px_rgba(22,33,62,.35)] sm:px-10 sm:py-10",
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <p className="text-sm text-ink-faint">{inv.merchant.vatNumber ? "Tax invoice" : "Invoice"}</p>
          <p className="num mt-0.5 text-2xl font-semibold tracking-[-0.01em]">{inv.number}</p>
        </div>
        <div className="max-w-[16rem] text-right text-sm">
          <p className="font-semibold">{inv.merchant.name}</p>
          {inv.merchant.address && <p className="text-ink-soft">{inv.merchant.address}</p>}
          {inv.merchant.vatNumber && <p className="num text-ink-soft">VAT {inv.merchant.vatNumber}</p>}
        </div>
      </header>

      <div className="mt-10 grid gap-6 text-sm sm:grid-cols-[1fr_auto]">
        <div>
          <p className="text-ink-faint">Billed to</p>
          <p className="mt-1 text-base font-medium">{inv.customer.name}</p>
          {inv.customer.email && <p className="text-ink-soft">{inv.customer.email}</p>}
          {inv.customer.vatNumber && <p className="num text-ink-soft">VAT {inv.customer.vatNumber}</p>}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-6 gap-y-1">
          <dt className="text-ink-faint">Issued</dt>
          <dd className="num text-right">{date(inv.issueDate)}</dd>
          <dt className="text-ink-faint">Due</dt>
          <dd className={clsx("num text-right", overdue && "font-medium text-alarm")}>{date(inv.dueDate)}</dd>
        </dl>
      </div>

      <div className="mt-8">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-ink text-left text-ink-soft">
              <th className="pb-2 font-medium">Description</th>
              <th className="hidden pb-2 text-right font-medium sm:table-cell">Qty</th>
              <th className="hidden pb-2 text-right font-medium sm:table-cell">Unit price</th>
              <th className="hidden pb-2 text-right font-medium sm:table-cell">VAT</th>
              <th className="pb-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {inv.items.map((it, i) => (
              <tr key={it.id ?? i} className="border-b border-rule">
                <td className="py-3 pr-4">
                  {it.description}
                  <span className="num block text-ink-faint sm:hidden">
                    {it.quantity} × {money(it.unitPrice, inv.currency).replace(`${inv.currency} `, "")}, VAT {it.taxRateBps / 100}%
                  </span>
                </td>
                <td className="num hidden py-3 text-right sm:table-cell">{it.quantity}</td>
                <td className="num hidden py-3 text-right sm:table-cell">{money(it.unitPrice, inv.currency).replace(`${inv.currency} `, "")}</td>
                <td className="num hidden py-3 text-right text-ink-soft sm:table-cell">{it.taxRateBps / 100}%</td>
                <td className="num py-3 text-right align-top">{money(it.lineSubtotal, inv.currency).replace(`${inv.currency} `, "")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-6 flex justify-end">
        <dl className="num grid w-full max-w-xs grid-cols-[1fr_auto] gap-y-1.5 text-sm">
          <dt className="text-ink-soft">Subtotal</dt>
          <dd className="text-right">{money(inv.subtotal, inv.currency)}</dd>
          <dt className="text-ink-soft">VAT</dt>
          <dd className="text-right">{money(inv.taxTotal, inv.currency)}</dd>
          <dt className="mt-2 border-t border-ink pt-2.5 text-base font-semibold">Total</dt>
          <dd className="mt-2 border-t border-ink pt-2.5 text-right text-base font-semibold">{money(inv.total, inv.currency)}</dd>
          {inv.amountPaid > 0 && inv.status !== "paid" && (
            <>
              <dt className="text-ink-soft">Paid</dt>
              <dd className="text-right">−{money(inv.amountPaid, inv.currency)}</dd>
              <dt className="font-medium">Amount due</dt>
              <dd className="text-right font-medium">{money(due, inv.currency)}</dd>
            </>
          )}
        </dl>
      </div>

      {inv.notes && (
        <div className="mt-10 max-w-md text-sm">
          <p className="text-ink-faint">Notes</p>
          <p className="mt-1 whitespace-pre-line text-ink-soft">{inv.notes}</p>
        </div>
      )}
      {stamp && (
        <Stamp
          kind={stamp}
          date={stamp === "paid" && inv.paidAt ? date(inv.paidAt) : undefined}
          animate={animateStamp}
          className="mx-auto mt-8 w-max opacity-[0.88] mix-blend-multiply sm:absolute sm:bottom-14 sm:left-12 sm:mt-0"
        />
      )}

    </article>
  );
}
