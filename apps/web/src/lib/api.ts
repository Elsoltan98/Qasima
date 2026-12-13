"use client";

import { useAuth } from "./auth";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: string[],
  ) {
    super(message);
  }
}

async function parseError(res: Response): Promise<ApiError> {
  let body: { message?: string | string[] } = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON error */
  }
  const details = Array.isArray(body.message) ? body.message : undefined;
  const message = details ? details[0] : ((body.message as string | undefined) ?? `Request failed (${res.status})`);
  return new ApiError(res.status, message, details);
}

type Options = Omit<RequestInit, "body"> & { body?: unknown; auth?: boolean };

/**
 * Calls the API through the same-origin /api proxy. Authenticated calls carry the
 * in-memory access token; on a 401 the token is refreshed once and the call retried.
 */
export async function api<T>(path: string, { body, auth = true, headers, ...init }: Options = {}): Promise<T> {
  const send = () => {
    const token = useAuth.getState().token;
    return fetch(`/api${path}`, {
      ...init,
      credentials: "same-origin",
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  };

  let res = await send();
  if (res.status === 401 && auth) {
    const refreshed = await useAuth.getState().refresh();
    if (refreshed) res = await send();
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** Fetches a binary (the invoice PDF) with auth, and opens it in a new tab. */
export async function openPdf(path: string) {
  const token = useAuth.getState().token;
  const res = await fetch(`/api${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) throw await parseError(res);
  const url = URL.createObjectURL(await res.blob());
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
