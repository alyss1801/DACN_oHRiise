"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ThemeProvider } from "next-themes";
import { LoginScreen } from "./login-screen";
import type { DemoUser } from "@/lib/backend-demo/types";

export async function backendApi<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, { credentials: "same-origin", cache: "no-store", method: body === undefined ? "GET" : "POST", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error ?? "Không kết nối được máy chủ."), { status: response.status });
  return data;
}
const Identity = createContext<{ user: DemoUser; refresh: () => Promise<void>; logout: () => Promise<void> } | null>(null);
export const useBackendIdentity = () => useContext(Identity);
export function AuthenticatedApplication({ children }: { children: (user: DemoUser, logout: () => void) => React.ReactNode }) {
  const [user, setUser] = useState<DemoUser | null>(null), [loaded, setLoaded] = useState(false), [error, setError] = useState("");
  const sequence = useRef(0);
  const signedIn = useRef(false);
  const refresh = useCallback(async () => {
    const order = ++sequence.current;
    try { const data = await backendApi<{ user: DemoUser }>("me"); if (order === sequence.current) { signedIn.current = true; setUser((old) => JSON.stringify(old) === JSON.stringify(data.user) ? old : data.user); setError(""); } }
    catch (cause) { if (order === sequence.current) { if ((cause as { status?: number }).status === 401) setUser(null); else setError((cause as Error).message); } }
    finally { if (order === sequence.current) setLoaded(true); }
  }, []);
  useEffect(() => { const initial = setTimeout(() => void refresh(), 0); const timer = setInterval(() => void refresh(), 2500); window.addEventListener("focus", refresh); window.addEventListener("ohriise-permissions-changed", refresh); const invalidate = () => { sequence.current++; }; return () => { invalidate(); clearTimeout(initial); clearInterval(timer); window.removeEventListener("focus", refresh); window.removeEventListener("ohriise-permissions-changed", refresh); }; }, [refresh]);
  const logout = useCallback(async () => { await backendApi("logout", {}); sequence.current++; signedIn.current = false; setUser(null); }, []);
  // eslint-disable-next-line react-hooks/refs -- Render prop receives logout as an event callback; it does not execute it during render.
  return <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>{!loaded ? <main className="backend-loading" role="status">Đang kiểm tra phiên đăng nhập…</main> : !user ? <LoginScreen sessionExpired={signedIn.current} onSignIn={() => void refresh()} onAuthenticate={async (email, password) => { await backendApi("login", { email, password }); await refresh(); }} /> : <Identity.Provider value={{ user, refresh, logout }}>{error && <p className="session-sync-error" role="alert">Không thể đồng bộ quyền phiên hiện tại. {error}</p>}{children(user, () => void logout())}</Identity.Provider>}</ThemeProvider>;
}
