"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Check, Copy, Plus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { toast } from "@/components/toast";
import { Button, Dialog, EmptyState, ErrorNote, Field, Input, PageTitle, Panel, Skeleton, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { Organization, PaymentLink } from "@/lib/types";

const schema = z.object({
  title: z.string().trim().min(2, "Give it a name customers will recognise"),
  description: z.string().max(500),
  amount: z.string().regex(/^\d{1,7}(\.\d{1,2})?$/, "Enter an amount like 250 or 249.50"),
});
type Values = z.infer<typeof schema>;

function NewLinkForm({ currency, onDone }: { currency: string; onDone: () => void }) {
  const qc = useQueryClient();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { title: "", description: "", amount: "" } });
  const create = useMutation({
    mutationFn: (v: Values) => api<PaymentLink>("/payment-links", { method: "POST", body: { ...v, description: v.description || null } }),
    onSuccess: (l) => {
      qc.invalidateQueries({ queryKey: ["links"] });
      toast.ok(`“${l.title}” is ready to share`);
      onDone();
    },
  });
  const { errors } = form.formState;
  return (
    <form onSubmit={form.handleSubmit((v) => create.mutate(v))} className="space-y-4" noValidate>
      <Field label="What it’s for" error={errors.title?.message}>
        {(id) => <Input id={id} autoFocus placeholder="Home brewing workshop" aria-invalid={!!errors.title} {...form.register("title")} />}
      </Field>
      <Field label={`Price (${currency})`} hint="VAT included" error={errors.amount?.message}>
        {(id) => <Input id={id} className="num" inputMode="decimal" aria-invalid={!!errors.amount} {...form.register("amount")} />}
      </Field>
      <Field label="Details for the customer">{(id) => <Textarea id={id} placeholder="Date, what’s included…" {...form.register("description")} />}</Field>
      <ErrorNote error={create.error} />
      <div className="flex justify-end">
        <Button type="submit" loading={create.isPending}>
          Create link
        </Button>
      </div>
    </form>
  );
}

export default function LinksPage() {
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ["links"], queryFn: () => api<PaymentLink[]>("/payment-links") });
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization") });
  const toggle = useMutation({
    mutationFn: (l: PaymentLink) => api(`/payment-links/${l.id}`, { method: "PATCH", body: { active: !l.active } }),
    onSuccess: (_, l) => {
      qc.invalidateQueries({ queryKey: ["links"] });
      toast.ok(l.active ? "Link turned off" : "Link turned on");
    },
  });

  return (
    <>
      <PageTitle title="Payment links">
        <Button onClick={() => setCreating(true)}>
          <Plus className="size-4" /> New link
        </Button>
      </PageTitle>
      <p className="-mt-4 mb-6 max-w-2xl text-ink-soft">
        A fixed-price link for things you sell again and again. Share it in a message or on Instagram; anyone with it can pay without an invoice.
      </p>
      {isLoading && <Skeleton className="h-48" />}
      {data?.length === 0 && (
        <Panel>
          <EmptyState title="No payment links yet" body="Create one for a workshop, a subscription or a gift card." action={<Button onClick={() => setCreating(true)}>New link</Button>} />
        </Panel>
      )}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data?.map((l) => {
          const url = `${window.location.origin}/l/${l.slug}`;
          return (
            <Panel key={l.id} className={clsx("flex flex-col p-5", !l.active && "bg-desk/60")}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold">{l.title}</p>
                  <p className="num text-ink-soft">{money(l.amount, l.currency)}</p>
                </div>
                <button
                  role="switch"
                  aria-checked={l.active}
                  aria-label={l.active ? "Turn link off" : "Turn link on"}
                  onClick={() => toggle.mutate(l)}
                  className={clsx("relative mt-1 h-6 w-11 shrink-0 rounded-full transition-colors", l.active ? "bg-money" : "bg-rule-strong")}
                >
                  <span className={clsx("absolute top-0.5 size-5 rounded-full bg-white shadow transition-[left]", l.active ? "left-[22px]" : "left-0.5")} />
                </button>
              </div>
              <p className="num mt-4 text-sm text-ink-soft">
                {l.paidCount} {l.paidCount === 1 ? "payment" : "payments"}, {money(l.collected, l.currency)} collected
              </p>
              <div className="mt-auto pt-5">
                <button
                  disabled={!l.active}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(url);
                      setCopied(l.id);
                      setTimeout(() => setCopied(null), 1500);
                    } catch {
                      toast.error("Couldn’t copy the link");
                    }
                  }}
                  className="flex w-full items-center gap-2 rounded-[var(--radius-control)] border border-rule-strong px-3 py-2.5 text-left text-sm text-ink-soft hover:border-ink-faint disabled:opacity-50"
                >
                  <span className="min-w-0 flex-1 truncate">{url.replace(/^https?:\/\//, "")}</span>
                  {copied === l.id ? <Check className="size-4 text-money" /> : <Copy className="size-4" />}
                </button>
              </div>
            </Panel>
          );
        })}
      </div>
      <Dialog open={creating} onClose={() => setCreating(false)} title="New payment link">
        {creating && <NewLinkForm currency={org.data?.currency ?? "SAR"} onDone={() => setCreating(false)} />}
      </Dialog>
    </>
  );
}
