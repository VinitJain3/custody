"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { handle } from "@/server/router";

export class ApiError extends Error { constructor(message: string, public status: number, public fields?: Record<string, string>) { super(message); } }

export async function api<T = any>(path: string, method = "GET", body?: unknown): Promise<T> {
  const { status, data } = await handle(method, path, body);
  if (status === 401 && !path.startsWith("auth/")) { location.href = "/login"; }
  if (status !== 200) throw new ApiError(data.error ?? "Something went wrong.", status, data.fields);
  return data as T;
}

export const REFRESH = "custody:refresh";
export const refreshAll = () => window.dispatchEvent(new Event(REFRESH));

/** Loads data and keeps in step with other people's actions by polling. */
export function useApi<T = any>(path: string | null, every = 2500) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(path);
  current.current = path;
  const load = useCallback(async () => {
    if (!path) return;
    try { const d = await api<T>(path); if (current.current === path) { setData(d); setError(null); } }
    catch (e) { if (current.current === path) setError((e as Error).message); }
  }, [path]);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, every);
    window.addEventListener(REFRESH, load);
    return () => { clearInterval(t); window.removeEventListener(REFRESH, load); };
  }, [load, every]);
  return { data, error, reload: load, setData };
}
