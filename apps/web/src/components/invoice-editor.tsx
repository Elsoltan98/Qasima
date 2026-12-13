"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { api } from "@/lib/api";
import { localDay, money } from "@/lib/format";
import type { Customer, Invoice, Organization, Paged } from "@/lib/types";
import { CustomerForm } from "./customer-form";
import { toast } from "./toast";
import { Button, Dialog, ErrorNote, Field, Input, Panel, Select, Textarea } from "./ui";

const amount = z
  .string()
  .trim()
  .regex(/^\d{1,9}(\.\d{1,2})?$/, "Enter an amount like 125 or 125.50");

const schema = z
  .object({
    customerId: z.string().min(1, "Choose a customer"),
    issueDate: z.string().min(1),
    dueDate: z.string().min(1),
    notes: z.string().max(1000).optional(),
    items: z
      .array(
        z.object({
          description: z.string().trim().min(1, "Describe the item"),
          quantity: z.coerce.number<string>().int("Whole numbers only").min(1, "At least 1"),
          unitPrice: amount,
          taxRatePercent: z.coerce.number<string>().min(0).max(100),
        }),
      )
      .min(1),
  })
  .refine((v) => v.dueDate >= v.issueDate, { path: ["dueDate"], message: "Due date can’t be before the issue date" });
type Values = z.input<typeof schema>;
type Parsed = z.output<typeof schema>;

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return localDay(d);
};

/** Mirrors the API: per-line tax rounded half-up to the minor unit. */
function previewTotals(items: Values["items"]) {
  let subtotal = 0;
  let tax = 0;
  for (const it of items ?? []) {
    const unit = Math.round(Number(it.unitPrice || 0) * 100);
    const line = (Number(it.quantity) || 0) * (Number.isFinite(unit) ? unit : 0);
    subtotal += line;
    tax += Math.round((line * (Number(it.taxRatePercent) || 0)) / 100);
  }
  return { subtotal, tax, total: subtotal + tax };
}

export function InvoiceEditor({ invoice }: { invoice?: Invoice }) {
  const router = useRouter();
  const qc = useQueryClient();
  const [newCustomer, setNewCustomer] = useState(false);
  const customers = useQuery({ queryKey: ["customers", "all"], queryFn: () => api<Paged<Customer>>("/customers?pageSize=100") });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });
  const currency = org.data?.currency ?? "SAR";
  const today = localDay();

  const form = useForm<Values, unknown, Parsed>({
    resolver: zodResolver(schema),
    defaultValues: invoice
      ? {
          customerId: invoice.customer.id,
          issueDate: invoice.issueDate,
          dueDate: invoice.dueDate,
          notes: invoice.notes ?? "",
          items: invoice.items.map((i) => ({
            description: i.description,
            quantity: String(i.quantity),
            unitPrice: (i.unitPrice / 100).toFixed(2),
            taxRatePercent: String(i.taxRateBps / 100),
          })),
        }
      : {
          customerId: "",
          issueDate: today,
          dueDate: addDays(today, 14),
          notes: "",
          items: [{ description: "", quantity: "1", unitPrice: "", taxRatePercent: "15" }],
        },
  });
  const items = useFieldArray({ control: form.control, name: "items" });
  const watched = useWatch({ control: form.control, name: "items" });
  const totals = previewTotals(watched);
  const { errors } = form.formState;

  const save = useMutation({
    mutationFn: async ({ values, send }: { values: Parsed; send: boolean }) => {
      const body = { ...values, notes: values.notes || null };
      const saved = invoice
        ? await api<Invoice>(`/invoices/${invoice.id}`, { method: "PUT", body })
        : await api<Invoice>("/invoices", { method: "POST", body });
      if (send) await api(`/invoices/${saved.id}/send`, { method: "POST" });
      return { saved, send };
    },
    onSuccess: ({ saved, send }) => {
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["invoice", saved.id] });
      toast.ok(send ? `${saved.number} sent` : `${saved.number} saved as draft`);
      router.push(`/invoices/${saved.id}`);
    },
  });

  const submit = (send: boolean) => form.handleSubmit((values) => save.mutate({ values, send }));

  return (
    <form onSubmit={(e) => e.preventDefault()} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Panel className="grid gap-5 p-6 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <Field label="Customer" error={errors.customerId?.message}>
              {(id) => (
                <div className="flex gap-2">
                  <Select id={id} aria-invalid={!!errors.customerId} {...form.register("customerId")}>
                    <option value="">Choose a customer</option>
                    {customers.data?.items.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                        {c.email ? ` (${c.email})` : ""}
                      </option>
                    ))}
                  </Select>
                  <Button type="button" variant="secondary" onClick={() => setNewCustomer(true)}>
                    <Plus className="size-4" /> New
                  </Button>
                </div>
              )}
            </Field>
          </div>
          <Field label="Issue date">{(id) => <Input id={id} type="date" {...form.register("issueDate")} />}</Field>
          <Field label="Due date" error={errors.dueDate?.message}>
            {(id) => <Input id={id} type="date" aria-invalid={!!errors.dueDate} {...form.register("dueDate")} />}
          </Field>
          <div className="flex items-end gap-1.5 pb-0.5">
            {[7, 14, 30].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => form.setValue("dueDate", addDays(form.getValues("issueDate"), n), { shouldValidate: true })}
                className="h-10 rounded-lg border border-rule px-2.5 text-sm text-ink-soft hover:border-rule-strong hover:text-ink"
              >
                Net {n}
              </button>
            ))}
          </div>
        </Panel>

        <Panel>
          <div className="hidden grid-cols-[minmax(0,1fr)_80px_130px_80px_120px_40px] gap-3 border-b border-rule px-6 py-3 text-sm text-ink-soft md:grid">
            <span>Item</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Unit price</span>
            <span className="text-right">VAT %</span>
            <span className="text-right">Amount</span>
            <span />
          </div>
          <ul>
            {items.fields.map((f, i) => {
              const it = watched?.[i];
              const line = (Number(it?.quantity) || 0) * Math.round(Number(it?.unitPrice || 0) * 100);
              const e = errors.items?.[i];
              return (
                <li key={f.id} className="grid grid-cols-2 gap-3 border-b border-rule px-6 py-4 md:grid-cols-[minmax(0,1fr)_80px_130px_80px_120px_40px] md:items-start">
                  <div className="col-span-2 md:col-span-1">
                    <Input placeholder="What you’re charging for" aria-label="Description" aria-invalid={!!e?.description} {...form.register(`items.${i}.description`)} />
                    {e?.description && <p className="mt-1 text-sm text-alarm">{e.description.message}</p>}
                  </div>
                  <Input className="num text-right" inputMode="numeric" aria-label="Quantity" aria-invalid={!!e?.quantity} {...form.register(`items.${i}.quantity`)} />
                  <div>
                    <Input className="num text-right" inputMode="decimal" placeholder="0.00" aria-label="Unit price" aria-invalid={!!e?.unitPrice} {...form.register(`items.${i}.unitPrice`)} />
                    {e?.unitPrice && <p className="mt-1 text-sm text-alarm">{e.unitPrice.message}</p>}
                  </div>
                  <Input className="num text-right" inputMode="decimal" aria-label="VAT percent" {...form.register(`items.${i}.taxRatePercent`)} />
                  <p className="num flex h-11 items-center justify-end font-medium">{money(line, currency).replace(`${currency} `, "")}</p>
                  <button
                    type="button"
                    onClick={() => items.remove(i)}
                    disabled={items.fields.length === 1}
                    className="flex h-11 items-center justify-center rounded-lg text-ink-faint hover:bg-desk hover:text-alarm disabled:opacity-30"
                    aria-label="Remove line"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="px-6 py-4">
            <Button type="button" variant="quiet" size="sm" onClick={() => items.append({ description: "", quantity: "1", unitPrice: "", taxRatePercent: "15" })}>
              <Plus className="size-4" /> Add a line
            </Button>
          </div>
        </Panel>

        <Panel className="p-6">
          <Field label="Notes for your customer" hint="Payment terms, bank details for transfers, or a thank-you">
            {(id) => <Textarea id={id} {...form.register("notes")} />}
          </Field>
        </Panel>
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <Panel className="p-6">
          <dl className="num grid grid-cols-[1fr_auto] gap-y-2 text-[15px]">
            <dt className="text-ink-soft">Subtotal</dt>
            <dd className="text-right">{money(totals.subtotal, currency)}</dd>
            <dt className="text-ink-soft">VAT</dt>
            <dd className="text-right">{money(totals.tax, currency)}</dd>
            <dt className="mt-2 border-t border-ink pt-3 text-lg font-semibold">Total</dt>
            <dd className="mt-2 border-t border-ink pt-3 text-right text-lg font-semibold">{money(totals.total, currency)}</dd>
          </dl>
          <div className="mt-6 space-y-2.5">
            <ErrorNote error={save.error} />
            <Button className="w-full" onClick={submit(true)} loading={save.isPending && save.variables?.send}>
              Save and send
            </Button>
            <Button className="w-full" variant="secondary" onClick={submit(false)} loading={save.isPending && !save.variables?.send}>
              Save as draft
            </Button>
          </div>
          <p className="mt-4 text-sm text-ink-faint">Sending locks the invoice and gives it a link your customer can pay by card.</p>
        </Panel>
      </aside>

      <Dialog open={newCustomer} onClose={() => setNewCustomer(false)} title="New customer">
        <CustomerForm
          onSaved={(c) => {
            qc.invalidateQueries({ queryKey: ["customers"] });
            qc.setQueryData<Paged<Customer>>(["customers", "all"], (old) => (old ? { ...old, items: [c, ...old.items] } : old));
            form.setValue("customerId", c.id, { shouldValidate: true });
            setNewCustomer(false);
          }}
        />
      </Dialog>
    </form>
  );
}
