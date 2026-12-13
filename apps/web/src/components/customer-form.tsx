"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { api } from "@/lib/api";
import type { Customer } from "@/lib/types";
import { toast } from "./toast";
import { Button, ErrorNote, Field, Input } from "./ui";

const schema = z.object({
  name: z.string().trim().min(1, "Enter a name"),
  email: z.union([z.literal(""), z.email("Enter a valid email")]),
  phone: z.string().trim().max(30),
  vatNumber: z.string().trim().max(20),
});
type Values = z.infer<typeof schema>;

export function CustomerForm({ customer, onSaved }: { customer?: Customer; onSaved: (c: Customer) => void }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: customer?.name ?? "", email: customer?.email ?? "", phone: customer?.phone ?? "", vatNumber: customer?.vatNumber ?? "" },
  });
  const save = useMutation({
    mutationFn: (v: Values) => {
      const body = { name: v.name, email: v.email || null, phone: v.phone || null, vatNumber: v.vatNumber || null };
      return customer
        ? api<Customer>(`/customers/${customer.id}`, { method: "PATCH", body })
        : api<Customer>("/customers", { method: "POST", body });
    },
    onSuccess: (c) => {
      toast.ok(customer ? "Customer updated" : `${c.name} added`);
      onSaved(c);
    },
  });
  const { errors } = form.formState;

  return (
    <form
      onSubmit={(e) => {
        e.stopPropagation();
        form.handleSubmit((v) => save.mutate(v))(e);
      }}
      className="space-y-4"
      noValidate
    >
      <Field label="Name" error={errors.name?.message}>
        {(id) => <Input id={id} autoFocus aria-invalid={!!errors.name} {...form.register("name")} />}
      </Field>
      <Field label="Email" hint="Where the invoice link goes" error={errors.email?.message}>
        {(id) => <Input id={id} type="email" aria-invalid={!!errors.email} {...form.register("email")} />}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Phone">{(id) => <Input id={id} type="tel" {...form.register("phone")} />}</Field>
        <Field label="VAT number" hint="For business customers">
          {(id) => <Input id={id} inputMode="numeric" {...form.register("vatNumber")} />}
        </Field>
      </div>
      <ErrorNote error={save.error} />
      <div className="flex justify-end pt-2">
        <Button type="submit" loading={save.isPending}>
          {customer ? "Save changes" : "Add customer"}
        </Button>
      </div>
    </form>
  );
}
