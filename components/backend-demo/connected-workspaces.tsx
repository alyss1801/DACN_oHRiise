"use client";
import { useEffect, useRef, useState } from "react";
import { backendApi, useBackendIdentity } from "@/components/authenticated-application";
import { RequestWorkspace, ReportsWorkspace } from "./backend-demo";
import type { DemoState } from "@/lib/backend-demo/types";

export function useConnectedRequests(enabled = true) {
  const identity = useBackendIdentity();
  const [state, setState] = useState<DemoState | null>(null), [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState("");
  const revision = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = () => {
      const current = revision.current;
      return backendApi<DemoState>("state").then((data) => {
        if (active && current === revision.current) { setState(data); setLoadError(""); }
      }).catch((cause: Error) => { if (active && current === revision.current) setLoadError(cause.message); });
    };
    void refresh(); const timer = setInterval(() => void refresh(), 2500);
    return () => { active = false; clearInterval(timer); };
  }, [enabled, identity?.user.id, identity?.user.version]);

  async function mutate(path: string, body: unknown, message: string) {
    setBusy(true); setError(""); setNotice("");
    revision.current += 1;
    try {
      const record = await backendApi<DemoState["requests"][number]>(path, body);
      revision.current += 1;
      setState((previous) => previous && { ...previous, requests: previous.requests.some((item) => item.id === record.id) ? previous.requests.map((item) => item.id === record.id ? record : item) : [record, ...previous.requests] });
      setNotice(message);
      return record;
    } catch (cause) {
      setError((cause as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }

  function clearFeedback() { setError(""); setNotice(""); }

  return { state, error: error || loadError, busy, notice, mutate, clearFeedback };
}

export function ConnectedRequests({ initialRequestId, mobileDemo }: { initialRequestId?: string; mobileDemo?: boolean }) {
  const { state, error, busy, notice, mutate } = useConnectedRequests();
  return (
    <div className="request-workspace">
      {state ? <RequestWorkspace state={state} busy={busy} initialRequestId={initialRequestId} feedback={error} notice={notice} mobileDemo={mobileDemo} mutate={async (path, body, message) => Boolean(await mutate(path, body, message))} /> :
        error ? <p className="backend-alert error" role="alert">{error}</p> : <p className="panel" role="status">Đang tải yêu cầu…</p>}
    </div>
  );
}
export function ConnectedReports() {
  const identity = useBackendIdentity();
  const [tick, setTick] = useState(0);
  useEffect(() => { const timer = setInterval(() => setTick((old) => old + 1), 3000); return () => clearInterval(timer); }, []);
  return <ReportsWorkspace version={identity?.user.version ?? 0} updatedAt={String(tick)} />;
}
