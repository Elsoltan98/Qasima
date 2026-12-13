"use client";

import clsx from "clsx";
import { Loader2, X } from "lucide-react";
import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import type { InvoiceStatus, PaymentStatus } from "@/lib/types";

type Variant = "primary" | "secondary" | "quiet" | "danger" | "danger-quiet";
const variants: Record<Variant, string> = {
  primary: "bg-stamp text-white shadow-[0_6px_16px_-8px_rgba(90,92,242,.8)] hover:bg-stamp-deep disabled:bg-ink-faint disabled:shadow-none",
  secondary: "border border-rule-strong bg-paper text-ink hover:border-ink-faint disabled:text-ink-faint",
  quiet: "text-ink-soft hover:bg-desk hover:text-ink",
  danger: "bg-alarm text-white hover:bg-[#a51d31]",
  "danger-quiet": "text-alarm hover:bg-alarm-soft",
};

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; size?: "md" | "sm" }
>(function Button({ variant = "primary", loading, size = "md", className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      className={clsx(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-[var(--radius-control)] font-medium transition-colors disabled:cursor-not-allowed",
        size === "md" ? "h-11 px-4 text-[15px]" : "h-9 px-3 text-sm",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
});

const control =
  "w-full rounded-[var(--radius-control)] border border-rule-strong bg-paper px-3.5 text-base text-ink placeholder:text-ink-faint transition-colors focus:border-stamp focus:outline-none focus:ring-3 focus:ring-stamp/15 aria-[invalid=true]:border-alarm";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={clsx(control, "h-11", className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={clsx(control, "min-h-24 py-2.5", className)} {...rest} />;
});

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...rest }, ref) {
  return <select ref={ref} className={clsx(control, "h-11 pe-8", className)} {...rest} />;
});

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="mt-1.5 text-sm text-alarm">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-sm text-ink-faint">{hint}</p>
      ) : null}
    </div>
  );
}

const invoiceTone: Record<InvoiceStatus | "overdue", [string, string]> = {
  draft: ["Draft", "text-wait bg-wait-soft"],
  open: ["Awaiting payment", "text-stamp bg-stamp-soft"],
  overdue: ["Overdue", "text-alarm bg-alarm-soft"],
  paid: ["Paid", "text-money bg-money-soft"],
  partially_refunded: ["Partly refunded", "text-ink-soft bg-desk"],
  refunded: ["Refunded", "text-ink-soft bg-desk"],
  void: ["Void", "text-ink-faint bg-desk line-through"],
};
export function InvoiceStatusLabel({ status, overdue }: { status: InvoiceStatus; overdue?: boolean }) {
  const [label, cls] = invoiceTone[overdue && status === "open" ? "overdue" : status];
  return <span className={clsx("inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium", cls)}>{label}</span>;
}

const paymentTone: Record<PaymentStatus, [string, string]> = {
  pending: ["Pending", "text-wait bg-wait-soft"],
  succeeded: ["Succeeded", "text-money bg-money-soft"],
  failed: ["Declined", "text-alarm bg-alarm-soft"],
  partially_refunded: ["Partly refunded", "text-ink-soft bg-desk"],
  refunded: ["Refunded", "text-ink-soft bg-desk"],
};
export function PaymentStatusLabel({ status }: { status: PaymentStatus }) {
  const [label, cls] = paymentTone[status];
  return <span className={clsx("inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-[13px] font-medium", cls)}>{label}</span>;
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-md bg-rule/70", className)} />;
}

export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={clsx("rounded-[var(--radius-card)] border border-rule bg-paper shadow-[0_1px_2px_rgba(28,33,54,.04)]", className)}>{children}</section>;
}

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
      <h1 className="text-[30px] font-semibold leading-tight tracking-[-0.01em]">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="px-6 py-16 text-center">
      <p className="text-lg font-medium">{title}</p>
      <p className="mx-auto mt-1.5 max-w-sm text-ink-soft">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-[var(--radius-control)] bg-alarm-soft px-3.5 py-2.5 text-sm text-alarm">
      {error instanceof Error ? error.message : "Something went wrong"}
    </p>
  );
}

/** A native <dialog>, so focus trapping and Escape come from the browser. */
export function Dialog({ open, onClose, title, children, width = "max-w-lg" }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={clsx("m-auto w-[calc(100%-2rem)] rounded-2xl bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/40", width)}
    >
      {open && (
        <div className="p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h2 className="text-xl font-semibold tracking-[-0.01em]">{title}</h2>
            <button onClick={onClose} className="-m-1.5 rounded-lg p-1.5 text-ink-faint hover:bg-desk hover:text-ink" aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
