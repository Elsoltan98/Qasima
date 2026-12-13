"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useParams } from "next/navigation";
import { InvoiceEditor } from "@/components/invoice-editor";
import { PageTitle, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import type { Invoice } from "@/lib/types";

export default function EditInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { data } = useQuery({ queryKey: ["invoice", id], queryFn: () => api<Invoice>(`/invoices/${id}`) });
  return (
    <>
      <Link href={`/invoices/${id}`} className="text-sm text-ink-soft hover:text-ink">
        ← Back to invoice
      </Link>
      <div className="mt-3">
        <PageTitle title={data ? `Edit ${data.number}` : "Edit invoice"} />
      </div>
      {data ? data.status === "draft" ? <InvoiceEditor invoice={data} /> : <p className="text-ink-soft">This invoice has been sent and can’t be edited.</p> : <Skeleton className="h-96" />}
    </>
  );
}
