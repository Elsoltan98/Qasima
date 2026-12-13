"use client";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowLeftRight, FileText, LayoutGrid, Link2, Plus, Search, Settings, User, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { Customer, InvoiceRow, Paged } from "@/lib/types";

interface Item {
  id: string;
  label: string;
  hint?: string;
  icon: typeof Search;
  href: string;
}

const PAGES: Item[] = [
  { id: "new", label: "New invoice", icon: Plus, href: "/invoices/new" },
  { id: "overview", label: "Overview", icon: LayoutGrid, href: "/dashboard" },
  { id: "invoices", label: "Invoices", icon: FileText, href: "/invoices" },
  { id: "payments", label: "Payments", icon: ArrowLeftRight, href: "/payments" },
  { id: "links", label: "Payment links", icon: Link2, href: "/links" },
  { id: "customers", label: "Customers", icon: Users, href: "/customers" },
  { id: "settings", label: "Settings", icon: Settings, href: "/settings" },
];

/** Cmd/Ctrl+K: jump to a page, an invoice by number or customer, or a customer. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [term, setTerm] = useState("");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      setQ("");
      setTerm("");
      setActive(0);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 200);
    return () => clearTimeout(id);
  }, [q]);

  const invoices = useQuery({
    queryKey: ["palette-invoices", term],
    queryFn: () => api<Paged<InvoiceRow>>(`/invoices?pageSize=5&search=${encodeURIComponent(term)}`),
    enabled: open && term.length > 0,
  });
  const customers = useQuery({
    queryKey: ["palette-customers", term],
    queryFn: () => api<Paged<Customer>>(`/customers?pageSize=4&search=${encodeURIComponent(term)}`),
    enabled: open && term.length > 0,
  });

  const groups = useMemo(() => {
    const t = term.toLowerCase();
    const pages = PAGES.filter((p) => !t || p.label.toLowerCase().includes(t));
    const inv: Item[] = (term ? (invoices.data?.items ?? []) : []).map((i) => ({
      id: i.id,
      label: `${i.number}, ${i.customer.name}`,
      hint: money(i.total, i.currency),
      icon: FileText,
      href: `/invoices/${i.id}`,
    }));
    const cus: Item[] = (term ? (customers.data?.items ?? []) : []).map((c) => ({
      id: c.id,
      label: c.name,
      hint: c.email ?? undefined,
      icon: User,
      href: `/invoices?q=${encodeURIComponent(c.name)}`,
    }));
    return [
      { title: "Invoices", items: inv },
      { title: "Customers", items: cus },
      { title: "Go to", items: pages },
    ].filter((g) => g.items.length > 0);
  }, [term, invoices.data, customers.data]);
  const flat = groups.flatMap((g) => g.items);

  const go = (item?: Item) => {
    if (!item) return;
    onClose();
    router.push(item.href);
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
      className="m-auto mt-[12vh] w-[calc(100%-2rem)] max-w-xl rounded-[var(--radius-card)] bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/30 backdrop:backdrop-blur-[2px]"
    >
      {open && (
        <div
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, flat.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(flat[active]);
            }
          }}
        >
          <label className="flex items-center gap-3 border-b border-rule px-5">
            <Search className="size-5 text-ink-faint" />
            <input
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              placeholder="Search invoices, customers or pages"
              className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-ink-faint focus-visible:outline-none"
              aria-label="Search"
            />
            <kbd className="rounded-md border border-rule px-1.5 py-0.5 text-xs text-ink-faint">Esc</kbd>
          </label>
          <div className="max-h-[50vh] overflow-y-auto p-2">
            {flat.length === 0 && <p className="px-3 py-8 text-center text-ink-soft">Nothing matches “{q}”.</p>}
            {groups.map((g) => (
              <div key={g.title} className="py-1">
                <p className="px-3 pb-1 pt-2 text-xs font-medium text-ink-faint">{g.title}</p>
                {g.items.map((item) => {
                  const i = flat.indexOf(item);
                  return (
                    <button
                      key={`${g.title}-${item.id}`}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => go(item)}
                      className={clsx("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left", i === active ? "bg-stamp-soft text-stamp" : "text-ink")}
                    >
                      <item.icon className="size-[18px] shrink-0 opacity-70" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.hint && <span className="num shrink-0 text-sm text-ink-faint">{item.hint}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      )}
    </dialog>
  );
}
