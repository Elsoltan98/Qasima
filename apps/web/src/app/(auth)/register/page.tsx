"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, ErrorNote, Field, Input, Select } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth, type SessionUser } from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().min(2, "Enter your name"),
  businessName: z.string().trim().min(2, "Enter your business name"),
  email: z.email("Enter a valid email"),
  password: z.string().min(10, "Use at least 10 characters"),
  currency: z.enum(["SAR", "USD", "AED", "EUR"]),
});
type Values = z.infer<typeof schema>;

export default function RegisterPage() {
  const router = useRouter();
  const setSession = useAuth((s) => s.setSession);
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currency: "SAR" } });
  const register = useMutation({
    mutationFn: (v: Values) => api<{ accessToken: string; user: SessionUser }>("/auth/register", { method: "POST", body: v, auth: false }),
    onSuccess: (s) => {
      setSession(s);
      router.replace("/dashboard");
    },
  });
  const { errors } = form.formState;

  return (
    <>
      <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.02em]">Create your account</h1>
      <p className="mt-2 text-ink-soft">
        Already have one?{" "}
        <Link href="/login" className="font-medium text-stamp hover:underline">
          Sign in
        </Link>
      </p>
      <form onSubmit={form.handleSubmit((v) => register.mutate(v))} className="mt-8 space-y-5" noValidate>
        <Field label="Your name" error={errors.name?.message}>
          {(id) => <Input id={id} autoComplete="name" aria-invalid={!!errors.name} {...form.register("name")} />}
        </Field>
        <Field label="Business name" hint="Shown on your invoices" error={errors.businessName?.message}>
          {(id) => <Input id={id} autoComplete="organization" aria-invalid={!!errors.businessName} {...form.register("businessName")} />}
        </Field>
        <Field label="Email" error={errors.email?.message}>
          {(id) => <Input id={id} type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {(id) => <Input id={id} type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...form.register("password")} />}
        </Field>
        <Field label="Currency" hint="Every invoice and link uses it">
          {(id) => (
            <Select id={id} {...form.register("currency")}>
              <option value="SAR">Saudi riyal (SAR)</option>
              <option value="AED">UAE dirham (AED)</option>
              <option value="USD">US dollar (USD)</option>
              <option value="EUR">Euro (EUR)</option>
            </Select>
          )}
        </Field>
        <ErrorNote error={register.error} />
        <Button type="submit" className="w-full" loading={register.isPending}>
          Create account
        </Button>
      </form>
    </>
  );
}
