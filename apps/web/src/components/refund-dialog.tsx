"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { money } from "@/lib/format";
import type { Payment } from "@/lib/types";
import { toast } from "./toast";
import { Button, Dialog, ErrorNote, Field, Input } from "./ui";

export function RefundDialog({ payment, open, onClose }: { payment: Payment; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const pending = payment.refunds.filter((r) => r.status === "pending").reduce((s, r) => s + r.amount, 0);
  const refundable = payment.amount - payment.amountRefunded - pending;
  const [amount, setAmount] = useState((refundable / 100).toFixed(2));
  const [reason, setReason] = useState("");
  // One key per dialog opening: a double click or a retried request can't refund twice.
  const idempotencyKey = useMemo(() => (open ? crypto.randomUUID() : ""), [open]);
  const minor = Math.round(Number(amount) * 100);
  const valid = /^\d+(\.\d{1,2})?$/.test(amount) && minor > 0 && minor <= refundable;

  const refund = useMutation({
    mutationFn: () =>
      api(`/payments/${payment.id}/refunds`, {
        method: "POST",
        body: { amount, reason: reason || null },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
    onSuccess: () => {
      toast.ok(`Refunded ${money(minor, payment.currency)}`);
      qc.invalidateQueries({ queryKey: ["invoice"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["payments"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      onClose();
    },
  });

  return (
    <Dialog open={open} onClose={onClose} title="Refund payment" width="max-w-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) refund.mutate();
        }}
        className="space-y-4"
      >
        <p className="text-ink-soft">
          Up to <span className="num font-medium text-ink">{money(refundable, payment.currency)}</span> can be refunded to the{" "}
          <span className="capitalize">{payment.cardBrand ?? "card"}</span> ending {payment.cardLast4 ?? "••••"}.
        </p>
        <Field label={`Amount (${payment.currency})`} error={amount && !valid ? "Enter an amount up to the refundable balance" : undefined}>
          {(id) => (
            <div className="flex gap-2">
              <Input id={id} className="num" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!amount && !valid} />
              <Button type="button" variant="secondary" onClick={() => setAmount((refundable / 100).toFixed(2))}>
                Full
              </Button>
            </div>
          )}
        </Field>
        <Field label="Reason" hint="Kept on the payment’s history">
          {(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Item arrived damaged" />}
        </Field>
        <ErrorNote error={refund.error} />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" disabled={!valid} loading={refund.isPending}>
            Refund {valid ? money(minor, payment.currency) : ""}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
