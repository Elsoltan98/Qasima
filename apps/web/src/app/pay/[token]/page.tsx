"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, Download, Lock } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef } from "react";
import { InvoicePaper, type PaperInvoice } from "@/components/invoice-paper";
import { Button, ErrorNote, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { date, localDay, money } from "@/lib/format";

type PublicInvoice = PaperInvoice & { amountDue: number };

function PayInvoice() {
  const { token } = useParams<{ token: string }>();
  const returned = useSearchParams().get("status");
  const { data: inv, error } = useQuery({
    queryKey: ["public-invoice", token],
    queryFn: () => api<PublicInvoice>(`/public/invoices/${token}`, { auth: false }),
    // Back from checkout, the webhook may land a moment after the redirect: poll briefly until it does.
    refetchInterval: (q) => (returned === "success" && q.state.data?.status === "open" && q.state.dataUpdateCount < 15 ? 1500 : false),
  });
  const wasOpen = useRef<boolean | null>(null);
  useEffect(() => {
    if (inv && wasOpen.current === null) wasOpen.current = inv.status === "open";
  }, [inv]);

  const pay = useMutation({
    mutationFn: () => api<{ url: string }>(`/public/invoices/${token}/checkout`, { method: "POST", auth: false }),
    onSuccess: ({ url }) => window.location.assign(url),
  });

  if (error) {
    return (
      <div className="mx-auto max-w-md px-5 py-24 text-center">
        <h1 className="text-2xl font-semibold">This invoice link doesn’t work</h1>
        <p className="mt-2 text-ink-soft">It may have been mistyped. Ask the business that sent it for a new link.</p>
      </div>
    );
  }
  if (!inv) return <Skeleton className="mx-auto mt-16 h-[640px] max-w-3xl" />;

  const overdue = inv.status === "open" && inv.dueDate < localDay();
  const justPaid = inv.status === "paid" && wasOpen.current === true;

  return (
    <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:py-16">
      <InvoicePaper className="self-start" inv={inv} overdue={overdue} animateStamp={justPaid} />
      <aside className="lg:sticky lg:top-10 lg:self-start">
        <div className="rounded-xl border border-rule bg-paper p-6">
          <p className="text-sm text-ink-soft">{inv.merchant.name}</p>
          {inv.status === "open" ? (
            <>
              <p className="mt-4 text-sm text-ink-soft">Amount due</p>
              <p className="num text-[32px] font-semibold leading-tight tracking-[-0.02em]">{money(inv.amountDue, inv.currency)}</p>
              <p className={overdue ? "mt-1 text-sm font-medium text-alarm" : "mt-1 text-sm text-ink-soft"}>
                {overdue ? `Was due ${date(inv.dueDate)}` : `Due ${date(inv.dueDate)}`}
              </p>
              {returned === "success" ? (
                <p className="mt-6 rounded-[var(--radius-control)] bg-stamp-soft px-3.5 py-3 text-sm text-stamp">Confirming your payment…</p>
              ) : (
                <>
                  {returned === "cancelled" && <p className="mt-6 text-sm text-ink-soft">Payment cancelled. Nothing was charged.</p>}
                  <Button className="mt-6 w-full" onClick={() => pay.mutate()} loading={pay.isPending}>
                    Pay {money(inv.amountDue, inv.currency)}
                  </Button>
                  <p className="mt-3 flex items-center justify-center gap-1.5 text-sm text-ink-faint">
                    <Lock className="size-3.5" /> Card details go straight to the payment processor
                  </p>
                </>
              )}
              <div className="mt-4">
                <ErrorNote error={pay.error} />
              </div>
            </>
          ) : inv.status === "paid" ? (
            <div className="mt-4">
              <p className="flex items-center gap-2 text-lg font-semibold text-money">
                <CircleCheck className="size-5" /> Paid
              </p>
              <p className="mt-1 text-ink-soft">
                {money(inv.total, inv.currency)} received{inv.paidAt ? ` on ${date(inv.paidAt)}` : ""}. Thank you.
              </p>
            </div>
          ) : (
            <p className="mt-4 text-ink-soft">
              {inv.status === "void" ? "This invoice was cancelled by the business. There’s nothing to pay." : "This invoice has been settled and refunded."}
            </p>
          )}
          <a href={`/api/public/invoices/${token}/pdf`} target="_blank" rel="noreferrer" className="mt-6 flex items-center justify-center gap-2 text-sm font-medium text-stamp hover:underline">
            <Download className="size-4" /> Download PDF
          </a>
        </div>
      </aside>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-16 h-[640px] max-w-3xl" />}>
      <PayInvoice />
    </Suspense>
  );
}
