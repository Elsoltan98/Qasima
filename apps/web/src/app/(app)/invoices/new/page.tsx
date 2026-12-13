"use client";

import Link from "next/link";
import { InvoiceEditor } from "@/components/invoice-editor";
import { PageTitle } from "@/components/ui";

export default function NewInvoicePage() {
  return (
    <>
      <Link href="/invoices" className="text-sm text-ink-soft hover:text-ink">
        ← Invoices
      </Link>
      <div className="mt-3">
        <PageTitle title="New invoice" />
      </div>
      <InvoiceEditor />
    </>
  );
}
