"use client";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowDownRight, ArrowUpRight, CircleAlert, Clock3, CreditCard, Download, Wallet } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { daysBetween, date, dateTime, localDay, money } from "@/lib/format";
import type { InvoiceRow, Organization, Paged, Payment } from "@/lib/types";

interface Summary {
  days: number;
  collected: number;
  previousCollected: number;
  paymentsCount: number;
  previousPaymentsCount: number;
  refunded: number;
  outstanding: { amount: number; count: number };
  overdue: { amount: number; count: number };
  series: { day: string; amount: number; invoices: number; links: number }[];
  months: { month: string; amount: number }[];
  statusBreakdown: { status: string; count: number; amount: number }[];
  recentPayments: Payment[];
  topCustomers: { id: string; name: string; paid: number }[];
}

const C = { indigo: "#5a5cf2", indigoLight: "#a9abff", teal: "#14b4c6", orange: "#f5894a", red: "#e5484d", grey: "#c9cddb", grid: "#eef0f5", axis: "#9aa0b4" };

const STATUS_META: Record<string, { label: string; color: string }> = {
  paid: { label: "Paid", color: C.indigo },
  open: { label: "Awaiting payment", color: C.teal },
  overdue: { label: "Overdue", color: C.red },
  draft: { label: "Draft", color: C.orange },
  partially_refunded: { label: "Partly refunded", color: C.indigoLight },
  refunded: { label: "Refunded", color: C.grey },
  void: { label: "Void", color: "#e4e6ee" },
};

const pct = (cur: number, prev: number) => (prev > 0 ? (cur - prev) / prev : null);
const initials = (s = "") =>
  s
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

function Trend({ value, days, invert }: { value: number | null; days: number; invert?: boolean }) {
  if (value === null) return <span className="text-sm text-ink-faint">No data for the {days} days before</span>;
  const up = value >= 0;
  const good = invert ? !up : up;
  return (
    <span className="flex items-center gap-1.5 text-sm text-ink-faint">
      <span className={clsx("inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[13px] font-medium", good ? "bg-money-soft text-money" : "bg-alarm-soft text-alarm")}>
        {up ? <ArrowUpRight className="size-3.5" /> : <ArrowDownRight className="size-3.5" />}
        {Math.abs(Math.round(value * 100))}%
      </span>
      vs previous {days} days
    </span>
  );
}

function StatCard({
  icon: Icon,
  tone,
  label,
  value,
  footer,
  href,
}: {
  icon: typeof Wallet;
  tone: "indigo" | "teal" | "orange" | "red";
  label: string;
  value?: string;
  footer: ReactNode;
  href?: string;
}) {
  const tile = { indigo: "bg-stamp-soft text-stamp", teal: "bg-teal-soft text-teal", orange: "bg-orange-soft text-orange", red: "bg-alarm-soft text-alarm" }[tone];
  const body = (
    <Panel className="h-full p-5 transition-shadow hover:shadow-[0_8px_24px_-12px_rgba(28,33,54,.18)]">
      <div className="flex items-center gap-3">
        <span className={clsx("grid size-10 place-items-center rounded-xl", tile)}>
          <Icon className="size-5" strokeWidth={1.9} />
        </span>
        <p className="text-ink-soft">{label}</p>
      </div>
      <p className="num mt-4 text-[28px] font-semibold leading-none tracking-[-0.01em]">{value ?? <Skeleton className="h-8 w-36" />}</p>
      <div className="mt-3">{footer}</div>
    </Panel>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function ChartTooltip({ active, payload, label, currency, labelFormat }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string; currency: string; labelFormat: (l: string) => string }) {
  if (!active || !payload?.length) return null;
  const total = payload.reduce((s, p) => s + p.value, 0);
  if (total === 0)
    return (
      <div className="rounded-xl border border-rule bg-paper px-3.5 py-3 text-sm shadow-[0_12px_32px_-12px_rgba(28,33,54,.3)]">
        <p className="text-ink-faint">{labelFormat(String(label))}</p>
        <p className="mt-0.5 text-ink-soft">No payments</p>
      </div>
    );
  const shown = payload.filter((p) => p.value > 0);
  return (
    <div className="rounded-xl border border-rule bg-paper px-3.5 py-3 text-sm shadow-[0_12px_32px_-12px_rgba(28,33,54,.3)]">
      <p className="text-ink-faint">{labelFormat(String(label))}</p>
      {shown.length > 1 && <p className="num mt-0.5 font-semibold">{money(total, currency)}</p>}
      <ul className="mt-1.5 space-y-1">
        {shown.map((p) => (
          <li key={p.name} className="flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ background: p.color }} />
            <span className="text-ink-soft">{p.name}</span>
            <span className="num ml-auto pl-4 font-medium">{money(p.value, currency)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function exportCsv(s: Summary, currency: string) {
  const rows = [["date", "from_invoices", "from_payment_links", "total", "currency"], ...s.series.map((d) => [d.day, (d.invoices / 100).toFixed(2), (d.links / 100).toFixed(2), (d.amount / 100).toFixed(2), currency])];
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.join(",")).join("\n")], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `qasima-collections-${localDay()}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

export default function DashboardPage() {
  const user = useAuth((s) => s.user);
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const summary = useQuery({ queryKey: ["dashboard", days], queryFn: () => api<Summary>(`/dashboard?days=${days}`) });
  const overdue = useQuery({ queryKey: ["invoices", "overdue"], queryFn: () => api<Paged<InvoiceRow>>("/invoices?status=overdue&pageSize=5") });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });
  const currency = org.data?.currency ?? "SAR";
  const s = summary.data;
  const today = localDay();

  const statusData = (s?.statusBreakdown ?? [])
    .filter((x) => x.status !== "void")
    .map((x) => ({ ...x, ...STATUS_META[x.status] }))
    .sort((a, b) => b.count - a.count);
  const invoiceCount = statusData.reduce((n, x) => n + x.count, 0);
  const thisMonth = today.slice(0, 7);
  const monthLabel = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "short" }).format(new Date(`${m}-01T00:00:00`));
  const tickEvery = days === 7 ? 0 : days === 30 ? 4 : 1;
  // 90 days of daily bars is too dense to read: group into weeks.
  const bars =
    days === 90 && s
      ? Array.from({ length: Math.ceil(s.series.length / 7) }, (_, w) => {
          const chunk = s.series.slice(w * 7, w * 7 + 7);
          return { day: chunk[0].day, invoices: chunk.reduce((n, d) => n + d.invoices, 0), links: chunk.reduce((n, d) => n + d.links, 0) };
        })
      : (s?.series ?? []);

  return (
    <>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.01em]">Overview</h1>
          <p className="mt-1 text-ink-soft">
            Hi {user?.name?.split(" ")[0]}, here’s how {org.data?.name ?? "your business"} did in the last {days} days.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Period" className="inline-flex rounded-[var(--radius-control)] border border-rule bg-paper p-1">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                role="radio"
                aria-checked={days === d}
                onClick={() => setDays(d)}
                className={clsx("rounded-lg px-3.5 py-1.5 text-sm transition-colors", days === d ? "bg-stamp-soft font-medium text-stamp" : "text-ink-soft hover:text-ink")}
              >
                {d} days
              </button>
            ))}
          </div>
          <button
            onClick={() => s && exportCsv(s, currency)}
            disabled={!s}
            className="inline-flex h-11 items-center gap-2 rounded-[var(--radius-control)] border border-rule bg-paper px-4 text-[15px] text-ink hover:border-rule-strong disabled:opacity-50"
          >
            <Download className="size-4" /> Export CSV
          </button>
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Wallet} tone="indigo" label="Collected" value={s && money(s.collected, currency)} footer={s ? <Trend value={pct(s.collected, s.previousCollected)} days={days} /> : <Skeleton className="h-5 w-40" />} />
        <StatCard
          icon={CreditCard}
          tone="teal"
          label="Payments"
          value={s && String(s.paymentsCount)}
          footer={s ? <Trend value={pct(s.paymentsCount, s.previousPaymentsCount)} days={days} /> : <Skeleton className="h-5 w-40" />}
          href="/payments"
        />
        <StatCard
          icon={Clock3}
          tone="orange"
          label="Waiting to be paid"
          value={s && money(s.outstanding.amount, currency)}
          footer={<span className="text-sm text-ink-faint">{s ? `${s.outstanding.count} open invoices` : ""}</span>}
          href="/invoices?status=open"
        />
        <StatCard
          icon={CircleAlert}
          tone="red"
          label="Overdue"
          value={s && money(s.overdue.amount, currency)}
          footer={<span className={clsx("text-sm", s?.overdue.count ? "text-alarm" : "text-ink-faint")}>{s ? (s.overdue.count ? `${s.overdue.count} invoices past due, worth chasing` : "Nothing overdue") : ""}</span>}
          href="/invoices?status=overdue"
        />
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Collections</h2>
              <p className="text-sm text-ink-faint">Money received per {days === 90 ? "week" : "day"}, after refunds</p>
            </div>
            <div className="flex items-center gap-4 text-sm text-ink-soft">
              <span className="flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: C.indigo }} /> Invoices
              </span>
              <span className="flex items-center gap-2">
                <span className="size-2.5 rounded-full" style={{ background: C.teal }} /> Payment links
              </span>
            </div>
          </div>
          <div className="mt-6 h-[330px]">
            {s ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={bars} margin={{ left: 0, right: 4, top: 8, bottom: 0 }} barCategoryGap={days === 7 ? "34%" : "22%"}>
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="day" tickFormatter={(d) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(`${d}T00:00:00`))} interval={tickEvery} tick={{ fill: C.axis, fontSize: 12 }} axisLine={false} tickLine={false} dy={8} />
                  <YAxis tickFormatter={(v) => money(v, currency, { compact: true }).replace(`${currency} `, "")} tick={{ fill: C.axis, fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip cursor={{ fill: "#f3f4fb", radius: 8 }} content={<ChartTooltip currency={currency} labelFormat={(l) => (days === 90 ? `Week of ${date(l)}` : date(l))} />} />
                  <Bar name="Invoices" dataKey="invoices" stackId="1" fill={C.indigo} radius={[3, 3, 0, 0]} />
                  <Bar name="Payment links" dataKey="links" stackId="1" fill={C.teal} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Skeleton className="h-full w-full" />
            )}
          </div>
        </Panel>

        <Panel className="p-6">
          <h2 className="text-lg font-semibold">Invoices by status</h2>
          <p className="text-sm text-ink-faint">All invoices you’ve issued</p>
          {s ? (
            <>
              <div className="relative mx-auto mt-2 h-[210px] w-full max-w-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusData} dataKey="count" nameKey="label" innerRadius={70} outerRadius={96} paddingAngle={2} cornerRadius={4} stroke="none" startAngle={90} endAngle={-270}>
                      {statusData.map((d) => (
                        <Cell key={d.status} fill={d.color} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
                  <div>
                    <p className="num text-3xl font-semibold">{invoiceCount}</p>
                    <p className="text-sm text-ink-faint">invoices</p>
                  </div>
                </div>
              </div>
              <ul className="mt-3 space-y-2.5">
                {statusData.map((d) => (
                  <li key={d.status}>
                    <Link href={`/invoices?status=${d.status === "partially_refunded" ? "" : d.status}`} className="flex items-center gap-2.5 text-[15px] hover:text-stamp">
                      <span className="size-2.5 rounded-full" style={{ background: d.color }} />
                      <span>{d.label}</span>
                      <span className="num ml-auto text-ink-faint">{d.count}</span>
                      <span className="num w-28 text-right font-medium">{money(d.amount, currency, { compact: true })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Skeleton className="mt-4 h-72" />
          )}
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Panel className="p-6">
          <div className="flex items-start justify-between">
            <div>
              <h2 className="text-lg font-semibold">Last 6 months</h2>
              <p className="text-sm text-ink-faint">Collected per month</p>
            </div>
            {s && <p className="num text-right text-sm text-ink-faint">This month so far<span className="block text-lg font-semibold text-ink">{money(s.months.at(-1)?.amount ?? 0, currency)}</span></p>}
          </div>
          <div className="mt-4 h-[240px]">
            {s ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={s.months} margin={{ left: 0, right: 0, top: 8, bottom: 0 }} barCategoryGap="28%">
                  <CartesianGrid stroke={C.grid} vertical={false} />
                  <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fill: C.axis, fontSize: 12 }} axisLine={false} tickLine={false} dy={8} />
                  <YAxis tickFormatter={(v) => money(v, currency, { compact: true }).replace(`${currency} `, "")} tick={{ fill: C.axis, fontSize: 12 }} axisLine={false} tickLine={false} width={44} />
                  <Tooltip cursor={{ fill: "#f3f4fb", radius: 10 }} content={<ChartTooltip currency={currency} labelFormat={(m) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" }).format(new Date(`${m}-01T00:00:00`))} />} />
                  <Bar dataKey="amount" name="Collected" radius={[10, 10, 10, 10]}>
                    {s.months.map((m) => (
                      <Cell key={m.month} fill={m.month === thisMonth ? C.indigo : "#dfe1fb"} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <Skeleton className="h-full w-full" />
            )}
          </div>
        </Panel>

        <Panel className="flex flex-col">
          <div className="flex items-baseline justify-between px-6 pb-3 pt-6">
            <div>
              <h2 className="text-lg font-semibold">Chase these</h2>
              <p className="text-sm text-ink-faint">Past their due date, longest first</p>
            </div>
            <Link href="/invoices?status=overdue" className="text-sm font-medium text-stamp hover:underline">
              View all
            </Link>
          </div>
          {overdue.data?.items.length === 0 && <p className="px-6 pb-6 text-ink-soft">Nothing overdue. Every sent invoice is paid or still within its terms.</p>}
          <ul className="flex-1">
            {[...(overdue.data?.items ?? [])]
              .sort((a, b) => a.dueDate.localeCompare(b.dueDate))
              .map((inv) => {
                const late = daysBetween(inv.dueDate, today);
                return (
                  <li key={inv.id} className="border-t border-rule">
                    <Link href={`/invoices/${inv.id}`} className="flex items-center gap-3.5 px-6 py-3.5 hover:bg-desk/60">
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-alarm-soft text-sm font-semibold text-alarm">{initials(inv.customer.name)}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{inv.customer.name}</p>
                        <p className="text-sm text-ink-faint">{inv.number}</p>
                      </div>
                      <div className="text-right">
                        <p className="num font-medium">{money(inv.total - inv.amountPaid, inv.currency)}</p>
                        <p className="text-sm text-alarm">{late} {late === 1 ? "day" : "days"} late</p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            {overdue.isLoading && <Skeleton className="mx-6 h-40" />}
          </ul>
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <Panel className="overflow-hidden">
          <div className="flex items-baseline justify-between px-6 pb-3 pt-6">
            <h2 className="text-lg font-semibold">Latest payments</h2>
            <Link href="/payments" className="text-sm font-medium text-stamp hover:underline">
              View all
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[15px]">
              <thead>
                <tr className="border-y border-rule bg-desk/60 text-left text-sm text-ink-faint">
                  <th className="px-6 py-2.5 font-normal">Payer</th>
                  <th className="hidden px-4 py-2.5 font-normal md:table-cell">For</th>
                  <th className="hidden px-4 py-2.5 font-normal sm:table-cell">Card</th>
                  <th className="px-6 py-2.5 text-right font-normal">Amount</th>
                </tr>
              </thead>
              <tbody>
                {s?.recentPayments.map((p) => (
                  <tr key={p.id} className="border-b border-rule last:border-0">
                    <td className="px-6 py-3">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-stamp-soft text-[13px] font-semibold text-stamp">{initials(p.customerEmail ?? "G")}</span>
                        <div className="min-w-0">
                          <p className="max-w-[14rem] truncate">{p.customerEmail ?? "Guest checkout"}</p>
                          <p className="text-sm text-ink-faint">{p.succeededAt && dateTime(p.succeededAt)}</p>
                        </div>
                      </div>
                    </td>
                    <td className="hidden max-w-[12rem] truncate whitespace-nowrap px-4 md:table-cell">{p.invoice ? <Link className="num hover:text-stamp" href={`/invoices/${p.invoice.id}`}>{p.invoice.number}</Link> : <span className="text-ink-soft">{p.paymentLink?.title}</span>}</td>
                    <td className="hidden whitespace-nowrap px-4 text-ink-soft sm:table-cell">
                      <span className="capitalize">{p.cardBrand}</span> {p.cardLast4 && `•• ${p.cardLast4}`}
                    </td>
                    <td className="num whitespace-nowrap px-6 text-right font-medium text-money">+{money(p.amount, p.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel className="p-6">
          <h2 className="text-lg font-semibold">Best customers</h2>
          <p className="text-sm text-ink-faint">Paid in the last {days} days</p>
          <ol className="mt-5 space-y-4">
            {s?.topCustomers.map((c, i) => {
              const top = s.topCustomers[0]?.paid || 1;
              return (
                <li key={c.id}>
                  <div className="flex justify-between gap-3 text-[15px]">
                    <span className="truncate">{c.name}</span>
                    <span className="num font-medium">{money(c.paid, currency, { compact: true })}</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-desk">
                    <div className="h-full rounded-full" style={{ width: `${(c.paid / top) * 100}%`, background: [C.indigo, C.teal, C.orange, C.indigoLight, C.grey][i] }} />
                  </div>
                </li>
              );
            })}
            {s?.topCustomers.length === 0 && <p className="text-ink-soft">No paid invoices in this period yet.</p>}
          </ol>
        </Panel>
      </div>
    </>
  );
}
