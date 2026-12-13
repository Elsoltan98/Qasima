"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, EmptyState, Input, InvoiceStatusLabel, PageTitle, Panel, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { date, localDay, money } from "@/lib/format";
import type { InvoiceRow, Paged } from "@/lib/types";

const TABS = [
  { value: "", label: "All" },
  { value: "draft", label: "Drafts" },
  { value: "open", label: "Awaiting payment" },
  { value: "overdue", label: "Overdue" },
  { value: "paid", label: "Paid" },
  { value: "void", label: "Void" },
];

export default function InvoicesPage() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const status = params.get("status") ?? "";
  const page = Number(params.get("page") ?? 1);
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [debounced, setDebounced] = useState(search);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(id);
  }, [search]);

  const setParam = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) v ? next.set(k, v) : next.delete(k);
    router.replace(`${pathname}?${next}`, { scroll: false });
  };

  const query = new URLSearchParams({ page: String(page), pageSize: "15", ...(status && { status }), ...(debounced && { search: debounced }) });
  const { data, isLoading, isFetching } = useQuery({
    queryKey: ["invoices", status, page, debounced],
    queryFn: () => api<Paged<InvoiceRow>>(`/invoices?${query}`),
    placeholderData: keepPreviousData,
  });
  const today = localDay();
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle title="Invoices">
        <Link href="/invoices/new">
          <Button>
            <Plus className="size-4" /> New invoice
          </Button>
        </Link>
      </PageTitle>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1" aria-label="Filter by status">
          {TABS.map((t) => (
            <button
              key={t.value}
              onClick={() => setParam({ status: t.value, page: "" })}
              aria-current={status === t.value ? "true" : undefined}
              className={clsx(
                "whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm transition-colors",
                status === t.value ? "bg-stamp-soft font-medium text-stamp" : "text-ink-soft hover:bg-paper hover:text-ink",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
        <label className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
          <Input
            className="pl-10"
            placeholder="Invoice number or customer"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setParam({ q: e.target.value, page: "" });
            }}
            aria-label="Search invoices"
          />
        </label>
      </div>

      <Panel className={clsx("overflow-hidden transition-opacity", isFetching && !isLoading && "opacity-70")}>
        <div className="overflow-x-auto">
          <table className="w-full text-[15px]">
            <thead>
              <tr className="border-b border-rule text-left text-sm text-ink-soft">
                <th className="px-5 py-3 font-medium">Invoice</th>
                <th className="px-5 py-3 font-medium">Customer</th>
                <th className="hidden px-5 py-3 font-medium md:table-cell">Due</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {isLoading &&
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={5} className="px-5 py-3">
                      <Skeleton className="h-7" />
                    </td>
                  </tr>
                ))}
              {data?.items.map((inv) => {
                const overdue = inv.status === "open" && inv.dueDate < today;
                return (
                  <tr key={inv.id} className="border-b border-rule last:border-0 hover:bg-desk/60">
                    <td className="px-5 py-0">
                      <Link href={`/invoices/${inv.id}`} className="num block py-3.5 font-medium hover:text-stamp">
                        {inv.number}
                      </Link>
                    </td>
                    <td className="max-w-[16rem] truncate px-5">{inv.customer.name}</td>
                    <td className={clsx("num hidden whitespace-nowrap px-5 md:table-cell", overdue ? "text-alarm" : "text-ink-soft")}>{date(inv.dueDate)}</td>
                    <td className="px-5">
                      <InvoiceStatusLabel status={inv.status} overdue={overdue} />
                    </td>
                    <td className="num whitespace-nowrap px-5 text-right font-medium">{money(inv.total, inv.currency)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {data?.items.length === 0 &&
          (status || debounced ? (
            <EmptyState title="No invoices match" body="Try another status or search term." />
          ) : (
            <EmptyState
              title="No invoices yet"
              body="Create your first invoice and send your customer a link to pay it by card."
              action={
                <Link href="/invoices/new">
                  <Button>New invoice</Button>
                </Link>
              }
            />
          ))}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between border-t border-rule px-5 py-3 text-sm text-ink-soft">
            <span className="num">
              Page {page} of {pages}, {data.total} invoices
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setParam({ page: String(page - 1) })}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setParam({ page: String(page + 1) })}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Panel>
    </>
  );
}
