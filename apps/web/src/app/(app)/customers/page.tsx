"use client";

import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CustomerForm } from "@/components/customer-form";
import { Button, Dialog, EmptyState, Input, PageTitle, Panel, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { Customer, Organization, Paged } from "@/lib/types";

export default function CustomersPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Customer | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setQ(search), 300);
    return () => clearTimeout(id);
  }, [search]);
  const { data, isLoading } = useQuery({
    queryKey: ["customers", q],
    queryFn: () => api<Paged<Customer>>(`/customers?pageSize=100${q ? `&search=${encodeURIComponent(q)}` : ""}`),
    placeholderData: keepPreviousData,
  });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });

  return (
    <>
      <PageTitle title="Customers">
        <Button onClick={() => setEditing("new")}>
          <Plus className="size-4" /> Add customer
        </Button>
      </PageTitle>
      <label className="relative mb-4 block w-full sm:w-80">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-faint" />
        <Input className="pl-10" placeholder="Name or email" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search customers" />
      </label>
      <Panel className="overflow-x-auto">
        <table className="w-full text-[15px]">
          <thead>
            <tr className="border-b border-rule text-left text-sm text-ink-soft">
              <th className="px-5 py-3 font-medium">Name</th>
              <th className="hidden px-5 py-3 font-medium md:table-cell">Email</th>
              <th className="px-5 py-3 text-right font-medium">Invoices</th>
              <th className="px-5 py-3 text-right font-medium">Billed</th>
              <th className="px-5 py-3" />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={5} className="p-5">
                  <Skeleton className="h-40" />
                </td>
              </tr>
            )}
            {data?.items.map((c) => (
              <tr key={c.id} className="border-b border-rule last:border-0">
                <td className="px-5 py-3.5">
                  <p className="font-medium">{c.name}</p>
                  {c.vatNumber && <p className="num text-sm text-ink-faint">VAT {c.vatNumber}</p>}
                </td>
                <td className="hidden px-5 text-ink-soft md:table-cell">{c.email ?? "No email"}</td>
                <td className="num px-5 text-right">
                  <Link href={`/invoices?q=${encodeURIComponent(c.name)}`} className="hover:text-stamp">
                    {c.invoiceCount}
                  </Link>
                </td>
                <td className="num whitespace-nowrap px-5 text-right">{money(c.totalBilled ?? 0, org.data?.currency)}</td>
                <td className="px-5 text-right">
                  <Button variant="quiet" size="sm" onClick={() => setEditing(c)}>
                    Edit
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.items.length === 0 &&
          (q ? (
            <EmptyState title="No customers match" body="Check the spelling, or add them as a new customer." />
          ) : (
            <EmptyState title="No customers yet" body="Add the people and businesses you bill. You can also add them while writing an invoice." action={<Button onClick={() => setEditing("new")}>Add customer</Button>} />
          ))}
      </Panel>
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "New customer" : "Edit customer"}>
        {editing && (
          <CustomerForm
            customer={editing === "new" ? undefined : editing}
            onSaved={() => {
              qc.invalidateQueries({ queryKey: ["customers"] });
              setEditing(null);
            }}
          />
        )}
      </Dialog>
    </>
  );
}
