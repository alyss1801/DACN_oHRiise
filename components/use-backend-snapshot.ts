"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { backendApi, useBackendIdentity } from "./authenticated-application";

export function useBackendSnapshot<T>(path: string, initial: T) {
  const userId = useBackendIdentity()?.user.id;
  const [snapshot, setSnapshot] = useState(initial);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const replace = useCallback((next: T) => { revision.current++; setSnapshot(next); setError(""); }, []);
  const refresh = useCallback(async () => {
    if (!userId) return;
    const current = ++revision.current;
    try {
      const next = await backendApi<T>(path);
      if (current === revision.current) { setSnapshot(next); setError(""); }
    } catch (cause) {
      if (current === revision.current) setError((cause as Error).message);
    }
  }, [path, userId]);
  useEffect(() => {
    if (!userId) return;
    const initialRead = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 3500);
    window.addEventListener("focus", refresh);
    const invalidate = () => { revision.current++; };
    return () => { invalidate(); window.clearTimeout(initialRead); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [refresh, userId]);
  return { connected: Boolean(userId), snapshot, replace, refresh, error };
}
