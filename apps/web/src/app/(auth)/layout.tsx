import { Suspense } from "react";
import { Stamp } from "@/components/stamp";

/** Sign-in pages: the form on the left, a stamped sheet on the right that says what the product does. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center gap-2.5 font-semibold">
          <img src="/icon.svg" alt="" className="size-7" />
          Qasima
        </div>
        <div className="flex flex-1 items-center">
          <div className="w-full max-w-sm py-12">
            <Suspense>{children}</Suspense>
          </div>
        </div>
      </div>
      <aside className="relative hidden overflow-hidden bg-stamp-deep lg:block">
        <div className="absolute inset-0 flex items-center justify-center p-16">
          <div className="relative w-full max-w-md rotate-[2deg] rounded-[6px] bg-paper p-9 shadow-2xl">
            <p className="text-sm text-ink-faint">Tax invoice</p>
            <p className="num text-xl font-semibold">INV-00128</p>
            <div className="mt-8 space-y-3 text-sm">
              {[
                ["Ethiopia Guji, 1 kg × 4", "660.00"],
                ["Barista training, half day", "850.00"],
                ["Espresso machine service", "450.00"],
              ].map(([d, a]) => (
                <div key={d} className="flex justify-between border-b border-rule pb-3">
                  <span>{d}</span>
                  <span className="num">{a}</span>
                </div>
              ))}
            </div>
            <div className="num mt-5 flex justify-between text-base font-semibold">
              <span>Total</span>
              <span>SAR 2,254.00</span>
            </div>
            <Stamp kind="paid" date="14 Dec 2026" className="absolute right-6 top-5 opacity-[0.88] mix-blend-multiply" />
          </div>
        </div>
        <p className="absolute inset-x-0 bottom-10 px-16 text-lg leading-snug text-white/80">
          Send an invoice, your customer pays by card, and the sheet stamps itself paid.
        </p>
      </aside>
    </div>
  );
}
