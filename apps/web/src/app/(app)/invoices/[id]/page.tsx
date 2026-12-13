"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, ExternalLink, Pencil } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { InvoicePaper } from "@/components/invoice-paper";
import { RefundDialog } from "@/components/refund-dialog";
import { toast } from "@/components/toast";
import { Button, Dialog, ErrorNote, InvoiceStatusLabel, Panel, PaymentStatusLabel, Skeleton } from "@/components/ui";
import { api, openPdf } from "@/lib/api";
import { dateTime, localDay, money } from "@/lib/format";
import type { Activity, Invoice, Organization, Payment } from "@/lib/types";

const EVENT_TEXT: Record<string, (a: Activity, cur: string) => string> = {
  "invoice.created": () => "Created",
  "invoice.updated": () => "Edited",
  "invoice.sent": () => "Sent to customer",
  "invoice.voided": () => "Voided",
  "invoice.paid": () => "Paid in full",
  "payment.succeeded": (a, c) => `Payment of ${money(Number(a.data.amount ?? 0), c)} received`,
  "payment.failed": () => "A payment attempt was declined",
  "refund.created": (a, c) => `Refund of ${money(Number(a.data.amount ?? 0), c)} requested`,
  "refund.succeeded": (a, c) => `${money(Number(a.data.amount ?? 0), c)} refunded`,
};

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const [confirmVoid, setConfirmVoid] = useState(false);

  const { data: inv, error } = useQuery({ queryKey: ["invoice", id], queryFn: () => api<Invoice>(`/invoices/${id}`) });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["invoice", id] });
    qc.invalidateQueries({ queryKey: ["invoices"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const send = useMutation({
    mutationFn: () => api(`/invoices/${id}/send`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      toast.ok("Invoice sent. Share the payment link with your customer.");
    },
  });
  const voidIt = useMutation({
    mutationFn: () => api(`/invoices/${id}/void`, { method: "POST" }),
    onSuccess: () => {
      refresh();
      setConfirmVoid(false);
      toast.ok("Invoice voided");
    },
  });
  const remove = useMutation({
    mutationFn: () => api(`/invoices/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      toast.ok("Draft deleted");
      router.replace("/invoices");
    },
  });

  if (error) return <ErrorNote error={error} />;
  if (!inv || !org.data)
    return (
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Skeleton className="h-[640px]" />
        <Skeleton className="h-80" />
      </div>
    );

  const overdue = inv.status === "open" && inv.dueDate < localDay();
  const payUrl = `${window.location.origin}/pay/${inv.publicToken}`;
  const due = Math.max(inv.total - inv.amountPaid, 0);
  const settled = inv.payments.filter((p) => p.status !== "pending" && p.status !== "failed");

  return (
    <>
      <Link href="/invoices" className="text-sm text-ink-soft hover:text-ink">
        ← Invoices
      </Link>
      <div className="mb-7 mt-3 flex flex-wrap items-center gap-3">
        <h1 className="num text-[32px] font-semibold leading-tight tracking-[-0.02em]">{inv.number}</h1>
        <InvoiceStatusLabel status={inv.status} overdue={overdue} />
      </div>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <InvoicePaper
          className="self-start"
          overdue={overdue}
          inv={{ ...inv, merchant: { name: org.data.name, vatNumber: org.data.vatNumber, address: org.data.address } }}
        />

        <div className="space-y-5 lg:sticky lg:top-24 lg:self-start">
          <Panel className="p-5">
            {inv.status === "draft" ? (
              <>
                <p className="text-ink-soft">This draft is private. Send it to lock it and get a payment link.</p>
                <div className="mt-4 grid gap-2">
                  <Button onClick={() => send.mutate()} loading={send.isPending}>
                    Send invoice
                  </Button>
                  <Link href={`/invoices/${id}/edit`}>
                    <Button variant="secondary" className="w-full">
                      <Pencil className="size-4" /> Edit
                    </Button>
                  </Link>
                  <Button variant="danger-quiet" onClick={() => remove.mutate()} loading={remove.isPending}>
                    Delete draft
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm text-ink-soft">{inv.status === "open" ? "Amount due" : "Total"}</p>
                <p className="num mt-0.5 text-3xl font-semibold tracking-[-0.01em]">{money(inv.status === "open" ? due : inv.total, inv.currency)}</p>
                {inv.status !== "void" && (
                  <div className="mt-4">
                    <p className="mb-1.5 text-sm font-medium">Payment link</p>
                    <div className="flex items-center gap-1 rounded-[var(--radius-control)] border border-rule-strong bg-desk p-1 ps-3">
                      <span className="min-w-0 flex-1 truncate text-sm text-ink-soft">{payUrl.replace(/^https?:\/\//, "")}</span>
                      <button
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(payUrl);
                            setCopied(true);
                            setTimeout(() => setCopied(false), 1500);
                          } catch {
                            toast.error("Couldn’t copy; select the link and copy it");
                          }
                        }}
                        className="rounded-md p-2 text-ink-soft hover:bg-paper hover:text-ink"
                        aria-label="Copy payment link"
                      >
                        {copied ? <Check className="size-4 text-money" /> : <Copy className="size-4" />}
                      </button>
                      <a href={payUrl} target="_blank" rel="noreferrer" className="rounded-md p-2 text-ink-soft hover:bg-paper hover:text-ink" aria-label="Open the customer’s page">
                        <ExternalLink className="size-4" />
                      </a>
                    </div>
                  </div>
                )}
                <div className="mt-4 grid gap-2">
                  <Button variant="secondary" onClick={() => openPdf(`/invoices/${id}/pdf`).catch((e) => toast.error(e.message))}>
                    <Download className="size-4" /> Download PDF
                  </Button>
                  {inv.status === "open" && settled.length === 0 && (
                    <Button variant="danger-quiet" onClick={() => setConfirmVoid(true)}>
                      Void invoice
                    </Button>
                  )}
                </div>
              </>
            )}
            <ErrorNote error={send.error ?? remove.error} />
          </Panel>

          {settled.length > 0 && (
            <Panel>
              <h2 className="px-5 pb-2 pt-4 font-semibold">Payments</h2>
              <ul>
                {settled.map((p) => {
                  const refundable = p.amount - p.amountRefunded - p.refunds.filter((r) => r.status === "pending").reduce((s, r) => s + r.amount, 0);
                  return (
                    <li key={p.id} className="border-t border-rule px-5 py-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="num font-medium">{money(p.amount, p.currency)}</span>
                        <PaymentStatusLabel status={p.status} />
                      </div>
                      <p className="mt-0.5 text-sm text-ink-soft">
                        <span className="capitalize">{p.cardBrand ?? "Card"}</span> {p.cardLast4 && `ending ${p.cardLast4}`}
                      </p>
                      <p className="text-sm text-ink-faint">{p.succeededAt && dateTime(p.succeededAt)}</p>
                      {p.refunds.map((r) => (
                        <p key={r.id} className="num mt-1 text-sm text-ink-soft">
                          −{money(r.amount, p.currency)} refunded{r.reason ? `: ${r.reason}` : ""}
                        </p>
                      ))}
                      {refundable > 0 && (
                        <Button variant="secondary" size="sm" className="mt-3" onClick={() => setRefunding(p)}>
                          Refund
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}

          <Panel className="p-5">
            <h2 className="font-semibold">History</h2>
            <ol className="mt-3 space-y-3 border-l border-rule-strong pl-4">
              {inv.timeline.map((a) => (
                <li key={a.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-paper bg-stamp" />
                  <p className="text-[15px]">{(EVENT_TEXT[a.type] ?? (() => a.type))(a, inv.currency)}</p>
                  <p className="text-sm text-ink-faint">{dateTime(a.createdAt)}</p>
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>

      {refunding && <RefundDialog payment={refunding} open={!!refunding} onClose={() => setRefunding(null)} />}
      <Dialog open={confirmVoid} onClose={() => setConfirmVoid(false)} title={`Void ${inv.number}?`} width="max-w-md">
        <p className="text-ink-soft">The payment link stops working and the invoice stays in your records marked void. This can’t be undone.</p>
        <ErrorNote error={voidIt.error} />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setConfirmVoid(false)}>
            Keep invoice
          </Button>
          <Button variant="danger" onClick={() => voidIt.mutate()} loading={voidIt.isPending}>
            Void invoice
          </Button>
        </div>
      </Dialog>
    </>
  );
}
