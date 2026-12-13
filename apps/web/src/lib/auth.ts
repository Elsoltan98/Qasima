"use client";

import { create } from "zustand";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: "owner" | "member";
  orgId: string;
}

interface AuthState {
  token: string | null;
  user: SessionUser | null;
  status: "unknown" | "signed-in" | "signed-out";
  setSession: (s: { accessToken: string; user: SessionUser }) => void;
  refresh: () => Promise<boolean>;
  signOut: () => Promise<void>;
}

let inflight: Promise<boolean> | null = null;

/**
 * The access token lives only in memory. On load (and whenever it expires) it is
 * re-issued from the httpOnly refresh cookie; concurrent callers share one refresh.
 */
export const useAuth = create<AuthState>((set) => ({
  token: null,
  user: null,
  status: "unknown",
  setSession: ({ accessToken, user }) => set({ token: accessToken, user, status: "signed-in" }),
  refresh: () => {
    inflight ??= (async () => {
      try {
        const res = await fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin" });
        if (!res.ok) {
          set({ token: null, user: null, status: "signed-out" });
          return false;
        }
        const body = await res.json();
        set({ token: body.accessToken, user: body.user, status: "signed-in" });
        return true;
      } catch {
        set({ token: null, user: null, status: "signed-out" });
        return false;
      } finally {
        setTimeout(() => (inflight = null), 0);
      }
    })();
    return inflight;
  },
  signOut: async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => {});
    set({ token: null, user: null, status: "signed-out" });
  },
}));
