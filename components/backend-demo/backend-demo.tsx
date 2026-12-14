"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ThemeProvider } from "next-themes";
import { ArrowRight, BarChart3, ClipboardCheck, Home, Inbox, LogOut, Plus, RefreshCw, Search, ShieldCheck, Sparkles } from "lucide-react";
import { WorkflowDesigner } from "@/components/workflow-designer/workflow-designer";
import { BrandMark } from "@/components/brand-mark";
import { FormField, StatusPill, WorkflowDialog } from "@/features/employee/workspace-frame";
import type { BusinessRequest } from "@/features/demo/demo-data-context";
import type { DemoReport, DemoState } from "@/lib/backend-demo/types";
import { clientCommandKey } from "@/lib/client-command-key";
import "./backend-demo.css";

type View = "home" | "approvals" | "reports" | "iam" | "workflow-designer";
const labels: Record<View, string> = { home: "Tổng quan", approvals: "Yêu cầu & phê duyệt", reports: "Báo cáo", iam: "Người dùng & phân quyền", "workflow-designer": "AI thiết kế quy trình" };
const roles = { employee: "Nhân viên", "team-lead": "Team Lead", hr: "HR", admin: "Quản trị viên" };
async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, { method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store", ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error ?? "Không thể kết nối backend."), { status: response.status });
  return result;
}
function initialView(value: string): View { return value === "ai-governance" ? "workflow-designer" : value.startsWith("access/") ? "iam" : Object.prototype.hasOwnProperty.call(labels, value) ? value as View : "home"; }

export function BackendDemo({ initialModule = "home" }: { initialModule?: string }) {
  return <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}><BackendWorkspace initialModule={initialModule} /></ThemeProvider>;
}
function BackendWorkspace({ initialModule }: { initialModule: string }) {
  const [state, setState] = useState<DemoState | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>(initialView(initialModule));
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [updatedAt, setUpdatedAt] = useState("");
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const order = ++sequence.current;
    try {
      const next = await api<DemoState>("state");
      if (sequence.current === order) { setState(next); setError(""); setUpdatedAt(new Date().toLocaleTimeString("vi-VN")); }
    } catch (cause) {
      if (sequence.current !== order) return;
      if ((cause as { status?: number }).status === 401) { setState(null); }
      else setError((cause as Error).message);
    } finally { if (sequence.current === order) setLoaded(true); }
  }, []);
  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 0);
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 3000);
    const focus = () => void refresh();
    const pop = () => setView(initialView(new URLSearchParams(window.location.search).get("module") ?? "home"));
    window.addEventListener("focus", focus); window.addEventListener("popstate", pop);
    const invalidate = () => { sequence.current++; };
    return () => { invalidate(); clearTimeout(first); clearInterval(timer); window.removeEventListener("focus", focus); window.removeEventListener("popstate", pop); };
  }, [refresh]);
  async function mutate(path: string, body: unknown, message: string) {
    setBusy(true); setError(""); setNotice("");
    try { await api(path, body); await refresh(); setNotice(message); return true; }
    catch (cause) { await refresh(); setError((cause as Error).message); return false; }
    finally { setBusy(false); }
  }
  function navigate(next: View) { setView(next); setNotice(""); window.history.pushState({}, "", next === "home" ? "/demo" : `/demo?module=${next}`); }
  if (!loaded) return <div className="backend-loading" role="status">Đang kiểm tra phiên backend…</div>;
  if (!state) return <BackendLogin error={error} onLogin={async (email, password) => { await api("login", { email, password }); await refresh(); }} />;
  const canReport = state.user.allowedCodes.includes("reports.view");
  const canIam = state.user.allowedCodes.includes("admin.permissions.assign");
  const canWorkflow = state.user.allowedCodes.includes("workflow.design");
  const menu = [{ id: "home" as const, icon: Home }, { id: "approvals" as const, icon: ClipboardCheck }, ...(canWorkflow ? [{ id: "workflow-designer" as const, icon: Sparkles }] : []), ...(canReport ? [{ id: "reports" as const, icon: BarChart3 }] : []), ...(canIam ? [{ id: "iam" as const, icon: ShieldCheck }] : [])];
  return <div className="backend-shell">
    <aside className="backend-nav"><BrandMark /><span className="backend-product-label">Không gian HRM</span><nav aria-label="Điều hướng backend">{menu.map(({ id, icon: Icon }) => <button key={id} className={view === id ? "active" : ""} onClick={() => navigate(id)}><Icon size={18} />{labels[id]}</button>)}</nav><div className="backend-identity"><strong>{state.user.name}</strong><span>{roles[state.user.role]}</span><small>{state.user.email}</small><button className="secondary-button" disabled={busy} onClick={async () => { if (await mutate("logout", {}, "")) { setState(null); setView("home"); } }}><LogOut size={15} />Đăng xuất</button></div></aside>
    <main className="backend-main"><header className="backend-topbar"><div><h1>{labels[view]}</h1><span>Ngày {state.businessDate} · {roles[state.user.role]}</span></div><button className="secondary-button" onClick={() => void refresh()}><RefreshCw size={15} />Đồng bộ</button></header>
      <div className="backend-sync"><span>Dữ liệu backend dùng chung · cập nhật {updatedAt} · tự đồng bộ 3 giây</span><span>Quyền v{state.user.version}</span></div>
      {error && <div className="backend-alert error" role="alert">{error} <button onClick={() => void refresh()}>Thử lại</button></div>}{notice && <div className="backend-alert" role="status">{notice}</div>}
      {view === "home" && <><section className="backend-facts"><article className="panel"><span>Yêu cầu trong phạm vi</span><strong>{state.requests.length}</strong></article><article className="panel"><span>{state.user.role === "hr" ? "Chờ tôi xử lý" : "Yêu cầu đang chờ"}</span><strong>{state.requests.filter((item) => item.status === "pending" && (state.user.role !== "hr" || item.approverId === state.user.employeeId)).length}</strong></article><article className="panel"><span>Tính năng Báo cáo</span><strong>{canReport ? "Được cấp" : "Chưa được cấp"}</strong></article></section><section className="panel backend-section"><h2>Việc tiếp theo</h2><p>{state.user.role === "employee" ? "Đăng ký WFH, theo dõi người duyệt và nhận kết quả từ HR trên cùng đơn." : state.user.role === "hr" ? "Kiểm tra đơn của nhân viên báo cáo trực tiếp và phê duyệt có căn cứ." : "Cấp hoặc thu hồi quyền Báo cáo cho tài khoản Nhân viên; thay đổi có hiệu lực ở phiên đang đăng nhập."}</p><button className="primary-button" onClick={() => navigate(canIam ? "iam" : "approvals")}>{canIam ? "Mở workspace phân quyền" : "Mở yêu cầu & phê duyệt"}</button></section></>}
      {view === "approvals" && <RequestWorkspace state={state} busy={busy} mutate={mutate} />}
      {view === "workflow-designer" && (canWorkflow ? <WorkflowDesigner key={state.user.id} /> : <section className="panel backend-section" role="alert"><h2>Chưa được cấp quyền workflow.design</h2><p>Liên hệ Quản trị viên để được cấp quyền thiết kế quy trình demo.</p></section>)}
      {view === "reports" && (canReport ? <ReportsWorkspace key={state.user.id} version={state.user.version} updatedAt={updatedAt} /> : <section className="panel backend-section" role="alert"><h2>Quyền truy cập đã bị thu hồi</h2><p>Bạn chưa được cấp reports.view. Liên hệ Quản trị viên.</p><button className="secondary-button" onClick={() => navigate("home")}>Về tổng quan</button></section>)}
      {view === "iam" && (canIam ? <IamWorkspace state={state} busy={busy} mutate={mutate} /> : <section className="panel backend-section" role="alert"><h2>Không có quyền quản trị IAM</h2></section>)}
    </main></div>;
}
function BackendLogin({ error, onLogin }: { error: string; onLogin: (email: string, password: string) => Promise<void> }) {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [busy, setBusy] = useState(false); const [failure, setFailure] = useState("");
  return <main className="backend-login"><section className="panel"><BrandMark /><h1>Đăng nhập oHRiise</h1><p>Mỗi người dùng một tài khoản riêng. Dữ liệu nghiệp vụ được lưu chung trên backend.</p><form onSubmit={async (event) => { event.preventDefault(); setBusy(true); setFailure(""); try { await onLogin(email, password); } catch (cause) { setFailure((cause as Error).message); } finally { setBusy(false); } }}><FormField label="Email"><input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></FormField><FormField label="Mật khẩu"><input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></FormField>{(failure || error) && <p role="alert">{failure || error}</p>}<button className="primary-button" disabled={busy}>{busy ? "Đang đăng nhập…" : "Đăng nhập"}</button></form><small>Tài khoản mẫu được cấp bằng lệnh seed; không dùng nút đổi vai trò.</small></section></main>;
}
type Mutate = (path: string, body: unknown, message: string) => Promise<boolean>;
export function WfhRequestDialog({ businessDate, initialDate, busy, feedback, blockedReason, onClose, onSubmit }: {
  businessDate?: string;
  initialDate?: string;
  busy: boolean;
  feedback?: string;
  blockedReason?: string;
  onClose: () => void;
  onSubmit: (input: { date: string; reason: string; key: string }) => Promise<void>;
}) {
  const id = useId();
  const [date, setDate] = useState<string>();
  const [reason, setReason] = useState("");
  const [key, setKey] = useState(clientCommandKey);
  const requestDate = date ?? initialDate ?? businessDate;
  const fieldsDisabled = Boolean(blockedReason || !businessDate);
  return <WorkflowDialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }} title="Đăng ký làm việc từ xa" description={blockedReason ? "Quyền gửi đơn theo tài khoản" : "Đơn được gửi đến quản lý trực tiếp để xem xét."}
    footer={<>
      <button className="secondary-button" disabled={busy} onClick={onClose}>{blockedReason ? "Đóng" : "Hủy"}</button>
      <button type="submit" form={id} className="primary-button" disabled={fieldsDisabled || !requestDate || busy || reason.trim().length < 10}>{busy ? "Đang gửi…" : "Gửi yêu cầu WFH"}</button>
    </>}>
    <form id={id} className="request-detail-form" onSubmit={async (event) => {
      event.preventDefault();
      if (!fieldsDisabled && requestDate && !busy && reason.trim().length >= 10) await onSubmit({ date: requestDate, reason, key });
    }}>
      {blockedReason && <p className="backend-alert" role="status">{blockedReason}</p>}
      {!blockedReason && feedback && <p className="backend-alert error" role="alert">{feedback}</p>}
      {!blockedReason && !businessDate && !feedback && <p role="status">Đang tải biểu mẫu WFH…</p>}
      <FormField label="Ngày WFH" required><input type="date" required disabled={fieldsDisabled} min={businessDate} value={requestDate ?? ""} onChange={(event) => { setDate(event.target.value); setKey(clientCommandKey()); }} /></FormField>
      <FormField label="Kế hoạch công việc" hint="Ít nhất 10 ký tự" required><textarea required disabled={fieldsDisabled} minLength={10} maxLength={2000} rows={4} value={reason} onChange={(event) => { setReason(event.target.value); setKey(clientCommandKey()); }} /></FormField>
    </form>
  </WorkflowDialog>;
}

export function nextWfhDate(state: DemoState) {
  const taken = new Set(state.requests.filter((item) => item.type === "WFH" && item.employeeId === state.user.employeeId && item.status !== "rejected").map((item) => item.date));
  const date = new Date(`${state.businessDate}T12:00:00Z`);
  while ([0, 6].includes(date.getUTCDay()) || taken.has(date.toISOString().slice(0, 10))) date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function RequestWorkspace({ state, busy, mutate, feedback, notice, initialRequestId = "", mobileDemo = false }: { state: DemoState; busy: boolean; mutate: Mutate; feedback?: string; notice?: string; initialRequestId?: string; mobileDemo?: boolean }) {
  const [filter, setFilter] = useState(""); const [query, setQuery] = useState(""); const [selectedId, setSelectedId] = useState(initialRequestId); const [note, setNote] = useState("");
  const [creating, setCreating] = useState(false);
  const rows = state.requests.filter((item) => (!filter || item.status === filter) && `${item.employee} ${item.id} ${item.detail}`.toLowerCase().includes(query.toLowerCase()));
  const selected = state.requests.find((item) => item.id === selectedId);
  const mayDecide = selected?.status === "pending" && selected.approverId === state.user.employeeId && state.user.allowedCodes.includes("leave.approve");
  const statuses = [["", "Tất cả"], ["pending", "Chờ duyệt"], ["approved", "Đã duyệt"], ["rejected", "Từ chối"]] as const;
  return (
    <div className="request-inbox">
      <div className="request-inbox-toolbar">
        <div><h2>{state.user.role === "hr" ? "Đơn được giao cho tôi" : "Yêu cầu của tôi"}</h2><p>Duyệt kế hoạch làm việc từ xa. Ngày công được xử lý riêng.</p></div>
        {state.user.role === "employee" && <button className="primary-button" onClick={() => setCreating(true)}><Plus size={16} /> Tạo đơn WFH</button>}
      </div>
      {notice && <p className="backend-alert" role="status">{notice}</p>}
      {selectedId && !selected && <p className="backend-alert" role="status">Không tìm thấy yêu cầu trong phạm vi của bạn.</p>}
      <section className="panel request-inbox-table" aria-label="Danh sách yêu cầu WFH">
        <div className="request-inbox-filters">
          <div className="segment-control request-status-tabs" role="group" aria-label="Lọc trạng thái">
            {statuses.map(([value, label]) => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}<b>{state.requests.filter((item) => !value || item.status === value).length}</b></button>)}
          </div>
          <label className="request-search"><Search size={16} aria-hidden="true" /><input aria-label="Tìm yêu cầu" placeholder="Tìm theo tên, mã hoặc nội dung" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </div>
        {rows.length ? <div className="table-scroll" tabIndex={0} aria-label="Bảng đơn WFH"><table className="data-table"><thead><tr><th scope="col">Người gửi</th><th scope="col">Ngày làm việc</th><th scope="col">Kế hoạch</th><th scope="col">Người duyệt</th><th scope="col">Trạng thái</th><th scope="col"><span className="sr-only">Tác vụ</span></th></tr></thead><tbody>
          {rows.map((item) => <tr key={item.id}><td><div className="request-person"><span className="avatar" aria-hidden="true">{item.initials}</span><div><strong>{item.employee}</strong><small>{item.id.slice(0, 16)}…</small></div></div></td><td data-label="Ngày WFH">{item.date}</td><td className="request-plan">{item.detail}</td><td data-label="Người duyệt">{item.approverName}</td><td><RequestStatus request={item} /></td><td><button className="row-action" onClick={() => { setSelectedId(item.id); setNote(""); }}>Chi tiết <ArrowRight size={14} /></button></td></tr>)}
        </tbody></table></div> : <div className="request-inbox-empty"><span className="workspace-title-icon"><Inbox size={21} aria-hidden="true" /></span><h3>{query || filter ? "Không có đơn phù hợp" : "Chưa có đơn WFH"}</h3>{(query || filter) && <button className="secondary-button" onClick={() => { setFilter(""); setQuery(""); }}>Xóa bộ lọc</button>}</div>}
      </section>
      {creating && <WfhRequestDialog businessDate={state.businessDate} initialDate={mobileDemo ? nextWfhDate(state) : undefined} busy={busy} feedback={feedback} onClose={() => setCreating(false)} onSubmit={async (input) => {
        if (await mutate("requests", input, "Đã gửi đơn đến quản lý trực tiếp.")) setCreating(false);
      }} />}
      {selected && <WorkflowDialog open onOpenChange={(open) => { if (!open) setSelectedId(""); }} title="Chi tiết đơn WFH" description={`${selected.employee} · ${selected.date}`} footer={mayDecide ? <>
        <button className="secondary-button" disabled={busy || note.trim().length < 8} onClick={() => void mutate(`requests/${selected.id}/decision`, { decision: "rejected", note }, "Đã từ chối đơn.")}>Từ chối</button>
        <button className="primary-button" disabled={busy} onClick={() => void mutate(`requests/${selected.id}/decision`, { decision: "approved", note }, "Đã duyệt kế hoạch WFH.")}>Phê duyệt</button>
      </> : <button className="secondary-button" onClick={() => setSelectedId("")}>Đóng</button>}>
        <div className="request-detail-form">
          {feedback && <p className="backend-alert error" role="alert">{feedback}</p>}
          <div><RequestStatus request={selected} /><p className="backend-record-id">{selected.id}</p></div>
          <FormField label="Người duyệt"><strong>{selected.approverName}</strong></FormField>
          <div className="request-detail-plan"><strong>Kế hoạch công việc</strong><p>{selected.detail}</p></div>
          {selected.note && <div className="request-detail-plan"><strong>Ghi chú quyết định</strong><p>{selected.note}</p></div>}
          {mayDecide && <FormField label="Căn cứ xử lý" hint="Bắt buộc khi từ chối, ít nhất 8 ký tự"><textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000} rows={3} /></FormField>}
        </div>
      </WorkflowDialog>}
    </div>
  );
}
function RequestStatus({ request }: { request: BusinessRequest }) { return <StatusPill tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>{request.status === "approved" ? "Đã duyệt" : request.status === "rejected" ? "Từ chối" : "Chờ quản lý duyệt"}</StatusPill>; }
export function ReportsWorkspace({ version, updatedAt }: { version: number; updatedAt: string }) {
  const [rows, setRows] = useState<DemoReport[]>([]); const [error, setError] = useState("");
  useEffect(() => { let active = true; api<DemoReport[]>("reports").then((next) => { if (active) { setRows(next); setError(""); } }).catch((cause) => { if (active) { setRows([]); setError(cause.message); } }); return () => { active = false; }; }, [version, updatedAt]);
  return <section className="panel backend-section"><h2>Báo cáo yêu cầu WFH</h2><p>Số liệu từ đơn backend trong phạm vi hiện hành; account Nhân viên chỉ thấy chính mình.</p>{error ? <p role="alert">{error}</p> : <div className="table-scroll"><table className="data-table"><thead><tr><th>Nhân viên</th><th>Đã gửi</th><th>Chờ duyệt</th><th>Đã duyệt</th><th>Từ chối</th></tr></thead><tbody>{rows.map((row) => <tr key={row.employeeId}><td>{row.name}</td><td>{row.submitted}</td><td>{row.pending}</td><td>{row.approved}</td><td>{row.rejected}</td></tr>)}</tbody></table></div>}</section>;
}
function IamWorkspace({ state, busy, mutate }: { state: DemoState; busy: boolean; mutate: Mutate }) {
  const target = state.accounts.find((account) => account.role === "employee");
  const [mode, setMode] = useState<"allow" | "deny" | "inherit">("allow"); const [reason, setReason] = useState("");
  return <div className="backend-stack"><section className="panel backend-section"><h2>Danh bạ tài khoản backend</h2><div className="table-scroll"><table className="data-table"><thead><tr><th>Tài khoản</th><th>Mẫu quyền</th><th>Phạm vi</th><th>Báo cáo</th></tr></thead><tbody>{state.accounts.map((account) => <tr key={account.id}><td>{account.name}<small>{account.email}</small></td><td>{account.templateNames.join(" + ")}</td><td>{account.scope.type === "self" ? "Bản thân" : account.scope.type === "company" ? "Toàn công ty" : account.scope.target}</td><td>{account.allowedCodes.includes("reports.view") ? "Được cấp" : "Chưa được cấp"}</td></tr>)}</tbody></table></div></section>
    {target && <section className="panel backend-section"><h2>Gán quyền tính năng cho {target.name}</h2><p>Quyền Báo cáo <code>reports.view</code> · phạm vi bản thân · nguồn override theo mô hình IAM hiện có.</p><form onSubmit={async (event) => { event.preventDefault(); if (await mutate("iam/grants", { accountId: target.id, permissionCode: "reports.view", mode, reason, expectedVersion: target.version }, "Đã áp dụng quyền và ghi audit. Phiên Nhân viên tự nhận thay đổi trong tối đa 3 giây khi tab đang mở.")) setReason(""); }}><div className="backend-form-grid"><FormField label="Thao tác"><select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}><option value="allow">Cấp quyền (Allow)</option><option value="deny">Thu hồi/chặn quyền (Deny)</option><option value="inherit">Kế thừa mẫu (Inherit)</option></select></FormField><FormField label="Lý do thay đổi"><textarea required minLength={8} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} /></FormField></div><p>Trước: <strong>{target.allowedCodes.includes("reports.view") ? "Được truy cập" : "Không được truy cập"}</strong> → Sau: <strong>{mode === "allow" ? "Được truy cập" : "Không được truy cập (mẫu Employee chưa cấp Báo cáo)"}</strong></p><button className="primary-button" disabled={busy || reason.trim().length < 8}>Áp dụng thay đổi</button></form><small>Workspace backend hiện hỗ trợ thay đổi quyền Báo cáo an toàn cho buổi demo. Các quyền khác chưa có mutation backend ở lối này.</small></section>}
    <section className="panel backend-section"><h2>Nhật ký backend</h2><div className="table-scroll"><table className="data-table"><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Kết quả/thay đổi</th><th>Lý do</th></tr></thead><tbody>{state.audit.map((event) => <tr key={event.id}><td>{new Date(event.at).toLocaleString("vi-VN")}</td><td>{state.accounts.find((account) => account.id === event.actorId)?.name ?? event.actorId}</td><td>{event.action}</td><td>{event.before ?? "—"} → {event.after ?? "Đã ghi nhận"}</td><td>{event.reason || "—"}</td></tr>)}</tbody></table></div></section></div>;
}
