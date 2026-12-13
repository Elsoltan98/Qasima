"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button, ErrorNote, Field, Input, Skeleton } from "@/components/ui";
import { api } from "@/lib/api";
import { money } from "@/lib/format";

interface Session {
  status: string;
  amount: number;
  currency: string;
  description: string;
  merchant: string;
  customerEmail: string | null;
  successUrl: string;
  cancelUrl: string;
}

const formatCard = (v: string) =>
  v
    .replace(/\D/g, "")
    .slice(0, 16)
    .replace(/(.{4})/g, "$1 ")
    .trim();

/**
 * Stands in for the card processor's hosted page when the API runs with PAYMENT_PROVIDER=demo.
 * With Stripe configured, customers go to Stripe Checkout instead and never see this page.
 */
function DemoCheckout() {
  const { session } = useParams<{ session: string }>();
  const { data, error } = useQuery({ queryKey: ["demo-session", session], queryFn: () => api<Session>(`/public/demo-checkout/${session}`, { auth: false }) });
  const [card, setCard] = useState("4242 4242 4242 4242");
  const [email, setEmail] = useState("");
  const [declined, setDeclined] = useState(false);
  const pay = useMutation({
    mutationFn: () =>
      api<{ outcome: string; redirectUrl: string | null }>(`/public/demo-checkout/${session}/complete`, {
        method: "POST",
        auth: false,
        body: { cardNumber: card, email: email || data?.customerEmail || null },
      }),
    onSuccess: (r) => {
      if (r.redirectUrl) window.location.assign(r.redirectUrl);
      else setDeclined(true);
    },
  });

  if (error) return <p className="mx-auto max-w-md px-5 py-24 text-center text-ink-soft">This checkout session has expired.</p>;
  if (!data) return <Skeleton className="mx-auto mt-24 h-[28rem] max-w-md" />;

  return (
    <div className="min-h-dvh bg-[#eef0f4]">
      <p className="bg-wait-soft px-5 py-2.5 text-center text-sm text-wait">
        Demo payment page. No card is charged; use 4000 0000 0000 0002 to see a decline.
      </p>
      <div className="mx-auto max-w-md px-5 py-14">
        <p className="text-ink-soft">{data.merchant}</p>
        <p className="num mt-1 text-[32px] font-semibold leading-tight tracking-[-0.02em]">{money(data.amount, data.currency)}</p>
        <p className="text-ink-soft">{data.description}</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setDeclined(false);
            pay.mutate();
          }}
          className="mt-8 space-y-4 rounded-xl bg-paper p-6 shadow-sm"
        >
          <Field label="Email">{(id) => <Input id={id} type="email" placeholder={data.customerEmail ?? "you@example.com"} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Field label="Card number">
            {(id) => <Input id={id} className="num" inputMode="numeric" autoComplete="off" value={card} onChange={(e) => setCard(formatCard(e.target.value))} />}
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Expiry">{(id) => <Input id={id} className="num" defaultValue="12 / 29" autoComplete="off" />}</Field>
            <Field label="CVC">{(id) => <Input id={id} className="num" defaultValue="123" autoComplete="off" />}</Field>
          </div>
          {declined && <p className="rounded-[var(--radius-control)] bg-alarm-soft px-3.5 py-2.5 text-sm text-alarm">Your card was declined. Try a different card.</p>}
          <ErrorNote error={pay.error} />
          <Button type="submit" className="w-full" loading={pay.isPending} disabled={data.status !== "pending"}>
            Pay {money(data.amount, data.currency)}
          </Button>
          <a href={data.cancelUrl} className="block text-center text-sm text-ink-soft hover:text-ink">
            Cancel and go back
          </a>
        </form>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-24 h-[28rem] max-w-md" />}>
      <DemoCheckout />
    </Suspense>
  );
}
