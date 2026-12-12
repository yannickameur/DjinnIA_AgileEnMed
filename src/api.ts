import { useState } from "react";
export function adminLoginUrl() {
  return "/admin/login?expire=1&retour=" + encodeURIComponent(location.pathname + location.search);
}
export function useDraft<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = sessionStorage.getItem(key);
      if (saved) return JSON.parse(saved);
    } catch {}
    return initial;
  });
  return [value, (next: T) => {
    setValue(next);
    try { sessionStorage.setItem(key, JSON.stringify(next)); } catch {}
  }] as const;
}
export async function api(path: string, body?: unknown, token?: string, signal?: AbortSignal) {
  const r = await fetch("/api" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Djinnia-Admin": "1",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const d = await r.json();
  if (!r.ok) {
    if (
      r.status === 401 &&
      location.pathname.startsWith("/admin") &&
      location.pathname !== "/admin/login"
    )
      location.replace(adminLoginUrl());
    throw Object.assign(Error(d.error || "Action impossible"),{status:r.status});
  }
  return d;
}
export function useAction() {
  const [error, E] = useState(""),
    [pending, P] = useState(false);
  async function run(fn: () => Promise<unknown>) {
    E("");
    P(true);
    try {
      await fn();
    } catch (e) {
      E((e as Error).message);
    } finally {
      P(false);
    }
  }
  return { error, pending, run };
}
