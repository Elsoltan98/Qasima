"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "@/components/toast";
import { Button, ErrorNote, Field, Input, PageTitle, Panel, Select, Skeleton, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Organization } from "@/lib/types";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your business name"),
  vatNumber: z.union([z.literal(""), z.string().regex(/^3\d{13}3$/, "KSA VAT numbers are 15 digits, starting and ending with 3")]),
  address: z.string().max(300),
  currency: z.enum(["SAR", "USD", "AED", "EUR"]),
  invoicePrefix: z.string().regex(/^[A-Z0-9-]{1,10}$/, "Up to 10 capital letters, digits or dashes"),
});
type Values = z.infer<typeof schema>;

export default function SettingsPage() {
  const qc = useQueryClient();
  const owner = useAuth((s) => s.user?.role === "owner");
  const { data } = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if (data)
      form.reset({
        name: data.name,
        vatNumber: data.vatNumber ?? "",
        address: data.address ?? "",
        currency: data.currency as Values["currency"],
        invoicePrefix: data.invoicePrefix,
      });
  }, [data, form]);
  const save = useMutation({
    mutationFn: (v: Values) => api<Organization>("/organization", { method: "PATCH", body: { ...v, vatNumber: v.vatNumber || null, address: v.address || null } }),
    onSuccess: (org) => {
      qc.setQueryData(["organization"], org);
      toast.ok("Settings saved");
    },
  });
  const { errors, isDirty } = form.formState;

  return (
    <>
      <PageTitle title="Settings" />
      {!data ? (
        <Skeleton className="h-96 max-w-2xl" />
      ) : (
        <Panel className="max-w-2xl p-6">
          <form onSubmit={form.handleSubmit((v) => save.mutate(v))} className="space-y-5" noValidate>
            <fieldset disabled={!owner} className="space-y-5">
              <Field label="Business name" hint="Printed on every invoice" error={errors.name?.message}>
                {(id) => <Input id={id} aria-invalid={!!errors.name} {...form.register("name")} />}
              </Field>
              <Field label="VAT number" hint="Add it to issue tax invoices with the QR code ZATCA requires on simplified invoices" error={errors.vatNumber?.message}>
                {(id) => <Input id={id} className="num" inputMode="numeric" aria-invalid={!!errors.vatNumber} {...form.register("vatNumber")} />}
              </Field>
              <Field label="Address">{(id) => <Textarea id={id} className="min-h-20" {...form.register("address")} />}</Field>
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Currency" hint="Applies to new invoices and links">
                  {(id) => (
                    <Select id={id} {...form.register("currency")}>
                      <option value="SAR">Saudi riyal (SAR)</option>
                      <option value="AED">UAE dirham (AED)</option>
                      <option value="USD">US dollar (USD)</option>
                      <option value="EUR">Euro (EUR)</option>
                    </Select>
                  )}
                </Field>
                <Field label="Invoice number prefix" hint="INV gives INV-00042" error={errors.invoicePrefix?.message}>
                  {(id) => <Input id={id} aria-invalid={!!errors.invoicePrefix} {...form.register("invoicePrefix")} />}
                </Field>
              </div>
            </fieldset>
            {!owner && <p className="text-sm text-ink-soft">Only the account owner can change these settings.</p>}
            <ErrorNote error={save.error} />
            {owner && (
              <div className="flex justify-end">
                <Button type="submit" disabled={!isDirty} loading={save.isPending}>
                  Save changes
                </Button>
              </div>
            )}
          </form>
        </Panel>
      )}
    </>
  );
}
