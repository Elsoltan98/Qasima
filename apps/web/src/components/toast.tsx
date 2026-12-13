"use client";

import { Check, CircleAlert } from "lucide-react";
import { create } from "zustand";

interface Toast {
  id: number;
  message: string;
  tone: "ok" | "error";
}
const useToasts = create<{ items: Toast[]; push: (t: Omit<Toast, "id">) => void }>((set) => ({
  items: [],
  push: (t) => {
    const id = Date.now() + Math.random();
    set((s) => ({ items: [...s.items, { ...t, id }] }));
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), 3800);
  },
}));

export const toast = {
  ok: (message: string) => useToasts.getState().push({ message, tone: "ok" }),
  error: (message: string) => useToasts.getState().push({ message, tone: "error" }),
};

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-5 z-[100] flex flex-col items-center gap-2 px-4">
      {items.map((t) => (
        <div
          key={t.id}
          className="rise pointer-events-auto flex items-center gap-2.5 rounded-full bg-ink px-4 py-2.5 text-sm text-white shadow-[0_8px_24px_-8px_rgba(22,33,62,.5)]"
        >
          {t.tone === "ok" ? <Check className="size-4 text-[#9fb1ff]" /> : <CircleAlert className="size-4 text-[#ff9aa8]" />}
          {t.message}
        </div>
      ))}
    </div>
  );
}
