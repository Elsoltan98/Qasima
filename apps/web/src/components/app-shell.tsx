"use client";

import { useQuery } from "@tanstack/react-query";
import clsx from "clsx";
import { ArrowLeftRight, FileText, LayoutGrid, Link2, LogOut, Menu, Plus, Search, Settings, Users, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Organization } from "@/lib/types";
import { CommandPalette } from "./command-palette";
import { Button, Skeleton } from "./ui";

const MAIN = [
  { href: "/dashboard", label: "Overview", icon: LayoutGrid },
  { href: "/invoices", label: "Invoices", icon: FileText },
  { href: "/payments", label: "Payments", icon: ArrowLeftRight },
  { href: "/links", label: "Payment links", icon: Link2 },
  { href: "/customers", label: "Customers", icon: Users },
];

const initials = (name = "") =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

function NavLink({ href, label, icon: Icon, active }: { href: string; label: string; icon: typeof LayoutGrid; active: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        "relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] transition-colors",
        active ? "bg-stamp-soft font-medium text-stamp" : "text-ink-soft hover:bg-desk hover:text-ink",
      )}
    >
      {active && <span className="absolute inset-y-2 -left-3 w-1 rounded-r-full bg-stamp" />}
      <Icon className="size-[19px]" strokeWidth={1.8} />
      {label}
    </Link>
  );
}

/** Restores the session from the refresh cookie, then renders the app; signed-out visitors go to /login. */
export function AppShell({ children }: { children: ReactNode }) {
  const { status, user, refresh, signOut } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const org = useQuery({ queryKey: ["organization"], queryFn: () => api<Organization>("/organization"), enabled: status === "signed-in" });

  useEffect(() => {
    if (status === "unknown") void refresh();
    if (status === "signed-out") router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, refresh, router, pathname]);
  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (status !== "signed-in") {
    return (
      <div className="flex min-h-dvh">
        <div className="hidden w-[264px] border-r border-rule bg-paper lg:block" />
        <div className="flex-1 p-8">
          <Skeleton className="h-10 w-48" />
          <Skeleton className="mt-8 h-72 w-full" />
        </div>
      </div>
    );
  }

  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const out = async () => {
    await signOut();
    router.replace("/login");
  };

  const sidebar = (
    <div className="flex h-full flex-col bg-paper">
      <Link href="/dashboard" className="flex h-[76px] items-center gap-3 px-6 text-xl font-semibold tracking-[-0.01em]">
        <img src="/icon.svg" alt="" className="size-9" />
        Qasima
      </Link>
      <nav className="mt-2 flex flex-col gap-1 px-5" aria-label="Main">
        <p className="px-3.5 pb-2 text-[13px] text-ink-faint">Menu</p>
        {MAIN.map((n) => (
          <NavLink key={n.href} {...n} active={isActive(n.href)} />
        ))}
      </nav>
      <nav className="mt-6 flex flex-col gap-1 border-t border-rule px-5 pt-6" aria-label="Account">
        <NavLink href="/settings" label="Settings" icon={Settings} active={isActive("/settings")} />
        <button onClick={out} className="flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[15px] text-ink-soft hover:bg-desk hover:text-ink">
          <LogOut className="size-[19px]" strokeWidth={1.8} />
          Sign out
        </button>
      </nav>
      <div className="mt-auto p-5">
        <div className="flex items-center gap-3 rounded-2xl bg-desk p-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-stamp text-sm font-semibold text-white">{initials(user?.name)}</span>
          <div className="min-w-0 leading-tight">
            <p className="truncate font-medium">{user?.name}</p>
            <p className="truncate text-sm text-ink-faint">{org.data?.name ?? " "}</p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-[264px]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] border-r border-rule lg:block">{sidebar}</aside>
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-ink/30" onClick={() => setDrawer(false)} />
          <aside className="rise absolute inset-y-0 left-0 w-[280px] shadow-2xl">{sidebar}</aside>
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-rule bg-desk/85 backdrop-blur">
        <div className="mx-auto flex h-[76px] max-w-[1280px] items-center gap-3 px-5 sm:px-8">
          <button className="rounded-xl p-2 text-ink-soft hover:bg-paper lg:hidden" onClick={() => setDrawer(true)} aria-label="Open menu">
            {drawer ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
          <button
            onClick={() => setPalette(true)}
            className="flex h-11 w-full max-w-md items-center gap-3 rounded-[var(--radius-control)] border border-rule bg-paper px-3.5 text-left text-ink-faint transition-colors hover:border-rule-strong"
          >
            <Search className="size-[18px]" />
            <span className="flex-1 truncate">Search invoices, customers…</span>
            <kbd className="hidden rounded-md border border-rule bg-desk px-1.5 text-xs sm:inline">⌘ K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-3">
            <Link href="/invoices/new" className={clsx("hidden sm:block", pathname.startsWith("/invoices") && "sm:hidden")}>
              <Button>
                <Plus className="size-4" /> New invoice
              </Button>
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1280px] px-5 pb-20 pt-8 sm:px-8">{children}</main>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}
