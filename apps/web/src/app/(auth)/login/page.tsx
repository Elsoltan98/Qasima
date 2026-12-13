"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth, type SessionUser } from "@/lib/auth";

const schema = z.object({
  email: z.email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
});
type Values = z.infer<typeof schema>;

export default function LoginPage() {
  const router = useRouter();
  const next = useSearchParams().get("next");
  const setSession = useAuth((s) => s.setSession);
  const form = useForm<Values>({ resolver: zodResolver(schema) });
  const login = useMutation({
    mutationFn: (v: Values) => api<{ accessToken: string; user: SessionUser }>("/auth/login", { method: "POST", body: v, auth: false }),
    onSuccess: (s) => {
      setSession(s);
      router.replace(next?.startsWith("/") ? next : "/dashboard");
    },
  });
  const { errors } = form.formState;

  return (
    <>
      <h1 className="text-[32px] font-semibold leading-tight tracking-[-0.02em]">Sign in</h1>
      <p className="mt-2 text-ink-soft">
        New here?{" "}
        <Link href="/register" className="font-medium text-stamp hover:underline">
          Create an account
        </Link>
      </p>
      <form onSubmit={form.handleSubmit((v) => login.mutate(v))} className="mt-8 space-y-5" noValidate>
        <Field label="Email" error={errors.email?.message}>
          {(id) => <Input id={id} type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register("email")} />}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {(id) => <Input id={id} type="password" autoComplete="current-password" aria-invalid={!!errors.password} {...form.register("password")} />}
        </Field>
        <ErrorNote error={login.error} />
        <Button type="submit" className="w-full" loading={login.isPending}>
          Sign in
        </Button>
      </form>
      <div className="mt-8 rounded-[var(--radius-control)] border border-dashed border-rule-strong p-4 text-sm text-ink-soft">
        <p>Looking around? Use the demo shop:</p>
        <button
          type="button"
          className="mt-2 font-medium text-stamp hover:underline"
          onClick={() => {
            form.setValue("email", "demo@qasima.app");
            form.setValue("password", "demo-password-2026");
            login.mutate({ email: "demo@qasima.app", password: "demo-password-2026" });
          }}
        >
          Sign in as Qahwa & Co.
        </button>
      </div>
    </>
  );
}
