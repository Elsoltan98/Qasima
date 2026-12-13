"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleCheck, Lock } from "lucide-react";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, ErrorNote, Field, Input, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { money } from "@/lib/format";

interface PublicLink {
  title: string;
  description: string | null;
  amount: number;
  currency: string;
  active: boolean;
  merchant: { name: string };
}

function PayLink() {
  const { slug } = useParams<{ slug: string }>();
  const status = useSearchParams().get("status");
  const [email, setEmail] = useState("");
  const { data, error } = useQuery({ queryKey: ["public-link", slug], queryFn: () => api<PublicLink>(`/public/links/${slug}`, { auth: false }) });
  const pay = useMutation({
    mutationFn: () => api<{ url: string }>(`/public/links/${slug}/checkout`, { method: "POST", auth: false, body: { email: email || null } }),
    onSuccess: ({ url }) => window.location.assign(url),
  });

  if (error) return <p className="mx-auto max-w-md px-5 py-24 text-center text-ink-soft">This payment link doesn’t exist.</p>;
  if (!data) return <Skeleton className="mx-auto mt-24 h-96 max-w-md" />;

  return (
    <div className="mx-auto max-w-md px-5 py-16">
      <p className="text-ink-soft">{data.merchant.name}</p>
      <h1 className="mt-2 text-[32px] font-semibold leading-tight tracking-[-0.02em]">{data.title}</h1>
      {data.description && <p className="mt-2 whitespace-pre-line text-ink-soft">{data.description}</p>}
      <p className="num mt-6 text-2xl font-semibold">{money(data.amount, data.currency)}</p>

      <div className="mt-8 rounded-xl border border-rule bg-paper p-6">
        {status === "success" ? (
          <div>
            <p className="flex items-center gap-2 text-lg font-semibold text-money">
              <CircleCheck className="size-5" /> Payment received
            </p>
            <p className="mt-1 text-ink-soft">Thanks! {data.merchant.name} has been notified.</p>
          </div>
        ) : !data.active ? (
          <p className="text-ink-soft">{data.merchant.name} has turned this link off, so it can’t take payments right now.</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              pay.mutate();
            }}
            className="space-y-4"
          >
            {status === "cancelled" && <p className="text-sm text-ink-soft">Payment cancelled. Nothing was charged.</p>}
            <Field label="Email for your receipt">{(id) => <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
            <ErrorNote error={pay.error} />
            <Button type="submit" className="w-full" loading={pay.isPending}>
              Pay {money(data.amount, data.currency)}
            </Button>
            <p className="flex items-center justify-center gap-1.5 text-sm text-ink-faint">
              <Lock className="size-3.5" /> Card details go straight to the payment processor
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-24 h-96 max-w-md" />}>
      <PayLink />
    </Suspense>
  );
}
