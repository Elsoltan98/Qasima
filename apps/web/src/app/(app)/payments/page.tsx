"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { RefundDialog } from "@/components/refund-dialog";
import { Button, EmptyState, PageTitle, Panel, PaymentStatusLabel, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { dateTime, money } from "@/lib/format";
import type { Paged, Payment } from "@/lib/types";

export default function PaymentsPage() {
  const [page, setPage] = useState(1);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const { data, isLoading } = useQuery({
    queryKey: ["payments", page],
    queryFn: () => api<Paged<Payment>>(`/payments?page=${page}&pageSize=20`),
    placeholderData: keepPreviousData,
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle title="Payments" />
      <Panel className="overflow-x-auto">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="border-b border-rule text-left text-sm text-ink-soft">
              <th className="px-5 py-3 font-medium">Date</th>
              <th className="px-5 py-3 font-medium">For</th>
              <th className="hidden px-5 py-3 font-medium md:table-cell">Card</th>
              <th className="px-5 py-3 font-medium">Status</th>
              <th className="px-5 py-3 text-right font-medium">Amount</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={6} className="p-5">
                  <Skeleton className="h-48" />
                </td>
              </tr>
            )}
            {data?.items.map((p) => {
              const refundable = p.amount - p.amountRefunded - p.refunds.filter((r) => r.status === "pending").reduce((s, r) => s + r.amount, 0);
              return (
                <tr key={p.id} className="border-b border-rule last:border-0">
                  <td className="num whitespace-nowrap px-5 py-3.5 text-ink-soft">{dateTime(p.succeededAt ?? p.createdAt)}</td>
                  <td className="px-5">
                    {p.invoice ? (
                      <Link href={`/invoices/${p.invoice.id}`} className="num font-medium hover:text-stamp">
                        {p.invoice.number}
                      </Link>
                    ) : (
                      <span className="font-medium">{p.paymentLink?.title}</span>
                    )}
                    <p className="max-w-[14rem] truncate text-sm text-ink-faint">{p.customerEmail ?? "Guest checkout"}</p>
                  </td>
                  <td className="hidden whitespace-nowrap px-5 capitalize text-ink-soft md:table-cell">
                    {p.cardBrand ?? "Card"} {p.cardLast4 && `•• ${p.cardLast4}`}
                  </td>
                  <td className="px-5">
                    <PaymentStatusLabel status={p.status} />
                  </td>
                  <td className="num whitespace-nowrap px-5 text-right">
                    <span className="font-medium">{money(p.amount, p.currency)}</span>
                    {p.amountRefunded > 0 && <p className="text-sm text-ink-faint">−{money(p.amountRefunded, p.currency)}</p>}
                  </td>
                  <td className="px-5 text-right">
                    {refundable > 0 && ["succeeded", "partially_refunded"].includes(p.status) && (
                      <Button variant="quiet" size="sm" onClick={() => setRefunding(p)}>
                        Refund
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {data?.items.length === 0 && <EmptyState title="No payments yet" body="When a customer pays an invoice or a payment link, it shows up here." />}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between border-t border-rule px-5 py-3 text-sm text-ink-soft">
            <span className="num">
              Page {page} of {pages}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Panel>
      {refunding && <RefundDialog payment={refunding} open onClose={() => setRefunding(null)} />}
    </>
  );
}
