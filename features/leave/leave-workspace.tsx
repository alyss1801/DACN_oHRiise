"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Plus, Search } from "lucide-react";
import { WorkspaceHeader, StatusPill } from "@/features/employee/workspace-frame";
import { useSession } from "@/features/session/session-context";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { useLeaveDemo } from "./leave-demo-context";
import { effectiveLeaveEntitlement, leaveBalance } from "./leave-model";
import type { LeaveRequest, LeaveStatus } from "./leave-model";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { demoBusinessDate } from "@/lib/demo-clock";
import { LeaveRequestDialog } from "./leave-request-dialog";

const labels: Record<LeaveStatus, string> = {
  "manager-pending": "Chờ quản lý", "hr-pending": "Chờ HR", approved: "Đã duyệt", rejected: "Từ chối",
  withdrawn: "Đã rút", "cancellation-pending": "Chờ hủy", cancelled: "Đã hủy",
};
const formatDate = (value: string) => value ? new Intl.DateTimeFormat("vi-VN").format(new Date(`${value}T00:00:00`)) : "—";
const leaveEventLabels: Record<string, string> = {
  submit: "Đã gửi đơn", submitted: "Đã gửi đơn", approve: "Đã duyệt", reject: "Đã từ chối",
  withdraw: "Đã rút đơn", "request-cancellation": "Đã xin hủy", "approve-cancellation": "Đã duyệt hủy",
  "reject-cancellation": "Đã từ chối hủy",
};

export function LeaveWorkspace({ moduleId, onNavigate, hrView = false, personalQueue, onOpenRecord }: {
  moduleId: string;
  onNavigate: (id: string) => void;
  hrView?: boolean;
  personalQueue?: "personal" | "pending";
  onOpenRecord?: () => void;
}) {
  const { session, can, backendUser } = useSession();
  const { employees, leaveAdjustments, adjustLeave, activities, policies } = useHrDemo();
  const { store, act } = useLeaveDemo();
  const selfId = (session.employeeId ?? personaEmployeeIds[session.id]);
  const me = employees.find((item) => item.id === selfId);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState(hrView && moduleId.endsWith("/pending") ? "hr-action" : "");
  const [branch, setBranch] = useState("");
  const [department, setDepartment] = useState("");
  const [selectedId, setSelectedId] = useState(moduleId.split("/")[2] ?? "");
  const [note, setNote] = useState("");
  const [tab, setTab] = useState(moduleId.includes("calendar") ? "calendar" : moduleId.includes("balances") ? "balances" : "requests");
  const [newForm, setNewForm] = useState(moduleId.endsWith("/new"));
  const [month, setMonth] = useState(() => demoBusinessDate().slice(0, 7));
  const [adjustEmployeeId, setAdjustEmployeeId] = useState("");
  const [adjustDays, setAdjustDays] = useState(0);
  const [adjustReason, setAdjustReason] = useState("");
  const people = useMemo(() => new Map(employees.map((item) => [item.id, item])), [employees]);
  const pendingQueue = personalQueue === "pending";
  const canCreate = !hrView && !pendingQueue && Boolean(me?.managerId) && can("approvals", "create");
  const scoped = store.requests.filter((item) => {
    const person = people.get(item.employeeId);
    if (!person) return false;
    if (hrView) return can("hr-leave") && (session.effectiveScope === "company" || (session.effectiveScope === "branch" && person.branch === session.branch));
    if (pendingQueue) return can("approvals", "approve") && item.managerId === selfId && item.employeeId !== selfId;
    if (personalQueue === "personal") return item.employeeId === selfId;
    return item.employeeId === selfId || item.managerId === selfId;
  });
  const visible = scoped.filter((item) => {
    const person = people.get(item.employeeId);
    return (!pendingQueue || item.status === "manager-pending") && (!query || `${item.id} ${person?.name ?? ""}`.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi")))
      && (!status || (status === "hr-action" ? ["hr-pending", "cancellation-pending"].includes(item.status) : item.status === status)) && (!branch || person?.branch === branch) && (!department || person?.department === department);
  });
  const selected = scoped.find((item) => item.id === selectedId);
  const leavePolicy = effectiveLeaveEntitlement(policies, demoBusinessDate());
  const balance = selfId && leavePolicy ? leaveBalance(store, selfId, leaveAdjustments[selfId] ?? 0, leavePolicy.days, demoBusinessDate().slice(0, 4)) : null;
  const title = hrView ? "Quản lý nghỉ phép" : pendingQueue ? "Đơn nghỉ chờ duyệt" : "Đơn nghỉ của tôi";
  const selectedPolicy = selected && effectiveLeaveEntitlement(policies, selected.from);
  const reviewContext = selected && selected.employeeId !== selfId && (hrView || selected.managerId === selfId);
  const selectedBalance = selected && selectedPolicy && reviewContext && leaveBalance(store, selected.employeeId, leaveAdjustments[selected.employeeId] ?? 0, selectedPolicy.days, selected.from.slice(0, 4));
  const overlapCount = selected && reviewContext ? store.requests.filter((item) => item.employeeId !== selected.employeeId && item.managerId === selected.managerId && (item.status === "approved" || item.status === "cancellation-pending") && item.from <= selected.to && item.to >= selected.from).length : 0;
  const leaveFiltersActive = Boolean(query.trim() || status || branch || department);
  const decide = async (item: LeaveRequest, action: Parameters<typeof act>[2]) => {
    if (!selfId) return;
    const result = await act(item.id, selfId, action, note);
    if (!result.ok) { toast.error(result.error); return; }
    setNote(""); toast.success(`Đã cập nhật đơn ${item.id} trong dữ liệu demo.`);
  };
  const actionFor = (item: LeaveRequest) => {
    if (item.employeeId === selfId) return item.status === "manager-pending" || item.status === "hr-pending" ? "withdraw" : item.status === "approved" ? "request-cancellation" : null;
    if (item.managerId === selfId && item.status === "manager-pending" && can("approvals", "approve")) return "manager";
    if (item.hrReviewerId === selfId && can("hr-leave", "approve")) return item.status === "hr-pending" ? "hr" : item.status === "cancellation-pending" ? "cancellation" : null;
    return null;
  };

  return <div className="page-stack hr-core leave-workspace">
    <WorkspaceHeader title={title} action={canCreate && visible.length > 0 && <button className="primary-button" onClick={() => setNewForm(true)}><Plus size={15} /> Tạo đơn nghỉ</button>} />
    {!hrView && !pendingQueue && balance && <div className="leave-summary"><span>Phép năm <strong>{balance.entitlement + balance.adjustment}</strong></span><span>Đã dùng <strong>{balance.used}</strong></span><span>Đang giữ <strong>{balance.reserved}</strong></span><span>Khả dụng <strong>{balance.available}</strong></span></div>}
    {newForm && !hrView && <LeaveRequestDialog onClose={() => setNewForm(false)} onSubmitted={(id) => {
      setNewForm(false);
      setSelectedId(id);
      setTab("requests");
    }} />}
    {hrView && <nav className="segment-control hr-core-tabs" aria-label="Chế độ xem nghỉ phép"><button className={tab === "requests" ? "active" : ""} onClick={() => setTab("requests")}>Đơn nghỉ ({scoped.length})</button>{hrView && <><button className={tab === "calendar" ? "active" : ""} onClick={() => setTab("calendar")}>Lịch đã duyệt</button><button className={tab === "balances" ? "active" : ""} onClick={() => setTab("balances")}>Số dư</button><button className={tab === "adjustments" ? "active" : ""} onClick={() => setTab("adjustments")}>Điều chỉnh phép</button></>}</nav>}
{tab === "requests" && <section className="panel hr-directory"><div className="hr-directory-tools"><label className="compact-search"><Search size={14} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Mã đơn hoặc nhân viên" aria-label="Tìm đơn nghỉ" /></label><select value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Lọc trạng thái"><option value="">Mọi trạng thái</option>{hrView && <option value="hr-action">Chờ HR xử lý</option>}{Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>{hrView && <><select value={branch} onChange={(event) => setBranch(event.target.value)} aria-label="Lọc chi nhánh"><option value="">Mọi chi nhánh</option>{[...new Set(employees.map((item) => item.branch))].map((item) => <option key={item}>{item}</option>)}</select><select value={department} onChange={(event) => setDepartment(event.target.value)} aria-label="Lọc phòng ban"><option value="">Mọi phòng ban</option>{[...new Set(employees.map((item) => item.department))].map((item) => <option key={item}>{item}</option>)}</select></>}</div>{visible.length > 0 && <div className="table-scroll"><table className="data-table"><thead><tr><th>Mã đơn</th><th>Nhân viên</th><th>Loại</th><th>Ngày nghỉ</th><th>Số ngày</th><th>Bước hiện tại</th><th>Trạng thái</th><th /></tr></thead><tbody>{visible.map((item) => <tr key={item.id}><td className="mono">{item.id}</td><td><strong>{people.get(item.employeeId)?.name}</strong><small>{people.get(item.employeeId)?.department}</small></td><td>{item.type === "annual" ? "Phép năm" : "Không lương"}</td><td>{formatDate(item.from)}{item.to !== item.from && ` – ${formatDate(item.to)}`}</td><td>{item.days}</td><td>{item.status === "manager-pending" ? people.get(item.managerId)?.name : item.status === "hr-pending" || item.status === "cancellation-pending" ? people.get(item.hrReviewerId)?.name : "—"}</td><td><StatusPill tone={item.status === "approved" ? "success" : item.status === "rejected" || item.status === "cancelled" ? "neutral" : "warning"}>{labels[item.status]}</StatusPill></td><td><button className="row-action" onClick={() => { setSelectedId(item.id); onOpenRecord?.(); }}>Chi tiết</button></td></tr>)}</tbody></table></div>}{!visible.length && <div className="hr-empty leave-empty"><strong>{leaveFiltersActive ? "Không tìm thấy hồ sơ phù hợp" : pendingQueue ? "Bạn chưa có yêu cầu cần duyệt" : hrView ? "Chưa có đơn nghỉ" : "Bạn chưa có đơn nghỉ"}</strong>{leaveFiltersActive ? <button className="secondary-button" onClick={() => { setQuery(""); setStatus(""); setBranch(""); setDepartment(""); }}>Xóa bộ lọc</button> : canCreate && <button className="primary-button" onClick={() => setNewForm(true)}><Plus size={15} /> Tạo đơn nghỉ</button>}</div>}</section>}
    {tab === "calendar" && <section className="panel hr-leave-calendar"><div className="hr-core-heading"><h2>Lịch nghỉ đã duyệt</h2><label>Tháng <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label></div><div className="hr-calendar-grid">{Array.from({ length: new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate() }, (_, index) => { const date = `${month}-${String(index + 1).padStart(2, "0")}`; return <div key={date}><strong>{index + 1}</strong>{scoped.filter((item) => item.status === "approved" && item.from <= date && item.to >= date).map((item) => <button key={item.id} onClick={() => { setSelectedId(item.id); setTab("requests"); }}>{people.get(item.employeeId)?.name}</button>)}</div>; })}</div></section>}
    {tab === "balances" && <section className="panel hr-directory"><div className="table-scroll"><table className="data-table"><thead><tr><th>Nhân viên</th><th>Chi nhánh</th><th>Được cấp</th><th>Điều chỉnh</th><th>Đã dùng</th><th>Đang giữ</th><th>Khả dụng</th></tr></thead><tbody>{employees.filter((item) => session.effectiveScope === "company" || item.branch === session.branch).map((item) => { const row = leaveBalance(store, item.id, leaveAdjustments[item.id] ?? 0, leavePolicy?.days ?? 0, demoBusinessDate().slice(0, 4)); return <tr key={item.id}><td>{item.name}<small>{item.id}</small></td><td>{item.branch}</td><td>{row.entitlement}</td><td>{row.adjustment}</td><td>{row.used}</td><td>{row.reserved}</td><td><strong>{row.available}</strong></td></tr>; })}</tbody></table></div></section>}
    {tab === "adjustments" && hrView && <section className="hr-leave-detail"><article className="panel leave-form"><div className="hr-core-heading"><h2>Điều chỉnh số dư phép</h2></div><label>Nhân viên<select value={adjustEmployeeId} onChange={(event) => setAdjustEmployeeId(event.target.value)}><option value="">Chọn nhân viên</option>{employees.filter((item) => session.effectiveScope === "company" || item.branch === session.branch).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></label><label>Số ngày (+ cấp bổ sung / − thu hồi)<input type="number" min={-12} max={12} step={0.5} value={adjustDays} onChange={(event) => setAdjustDays(Number(event.target.value))} /></label><label>Lý do<textarea rows={3} value={adjustReason} onChange={(event) => setAdjustReason(event.target.value)} placeholder="Căn cứ điều chỉnh, ít nhất 8 ký tự" /></label><button className="primary-button" disabled={!can("hr-leave", "edit") || !adjustEmployeeId || !adjustDays || adjustReason.trim().length < 8 || leaveBalance(store, adjustEmployeeId, leaveAdjustments[adjustEmployeeId] ?? 0, leavePolicy?.days ?? 0, demoBusinessDate().slice(0, 4)).available + adjustDays < 0} onClick={() => { adjustLeave(adjustEmployeeId, adjustDays, adjustReason); setAdjustDays(0); setAdjustReason(""); toast.success("Đã điều chỉnh số dư phép demo."); }}>Lưu điều chỉnh</button></article><aside className="panel"><span className="eyebrow">AUDIT TRAIL</span><h2>Lịch sử điều chỉnh</h2><div className="hr-activity-list">{activities.filter((item) => item.text.startsWith("Điều chỉnh") && (session.effectiveScope === "company" || item.branch === session.branch)).map((item) => <div key={item.id}><i /><span><strong>{item.text}</strong><small>{new Date(item.at).toLocaleString("vi-VN")}</small></span></div>)}</div></aside></section>}
    {tab === "requests" && selected && <section className="panel leave-detail"><div className="hr-core-heading"><div><span className="eyebrow">{selected.id}</span><h2>{people.get(selected.employeeId)?.name} · {labels[selected.status]}</h2></div><button className="secondary-button" onClick={() => setSelectedId("")}><ArrowLeft size={14} /> Đóng chi tiết</button></div><div className="leave-detail-grid"><p><strong>Thời gian</strong><br />{formatDate(selected.from)} – {formatDate(selected.to)} · {selected.days} ngày {selected.portion !== "full" ? selected.portion === "morning" ? "(sáng)" : "(chiều)" : ""}</p><p><strong>Loại & bàn giao</strong><br />{selected.type === "annual" ? "Phép năm" : "Không lương"} · {selected.handover}</p><p><strong>Lý do</strong><br />{selected.reason}</p><p><strong>Tuyến duyệt lúc gửi</strong><br />{people.get(selected.managerId)?.name ?? selected.managerId} → {people.get(selected.hrReviewerId)?.name ?? selected.hrReviewerId}</p>{reviewContext && <p><strong>Lịch nghỉ trùng trong nhóm</strong><br />{overlapCount ? `${overlapCount} đơn nghỉ đã duyệt trùng ngày` : "Không có đơn nghỉ đã duyệt trùng ngày"}</p>}{selectedBalance && <p><strong>Phép năm khả dụng hiện tại</strong><br />{selectedBalance.available} ngày</p>}</div><div className="hr-activity-list">{selected.events.map((event, index) => <div key={`${event.at}-${index}`}><i /><span><strong>{leaveEventLabels[event.action] ?? event.action}</strong><small>{people.get(event.actorId)?.name ?? event.actorId} · {new Date(event.at).toLocaleString("vi-VN")} · {event.note}</small></span></div>)}</div>{actionFor(selected) && <div className="leave-actions"><input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ghi chú quyết định / lý do hủy" aria-label="Ghi chú xử lý đơn" />{actionFor(selected) === "manager" || actionFor(selected) === "hr" ? <><button className="secondary-button" onClick={() => decide(selected, "reject")}>Từ chối</button><button className="primary-button" onClick={() => decide(selected, "approve")}>Duyệt bước này</button></> : actionFor(selected) === "cancellation" ? <><button className="secondary-button" onClick={() => decide(selected, "reject-cancellation")}>Giữ đơn</button><button className="primary-button" onClick={() => decide(selected, "approve-cancellation")}>Chấp nhận hủy</button></> : <button className="secondary-button" onClick={() => decide(selected, actionFor(selected) as "withdraw" | "request-cancellation")}>{actionFor(selected) === "withdraw" ? "Rút đơn" : "Yêu cầu hủy"}</button>}</div>}</section>}
    {!hrView && <p className="leave-disclaimer">{backendUser ? "Đơn nghỉ được đồng bộ theo tài khoản." : "Đơn nghỉ demo được lưu trên trình duyệt."}</p>}
    {hrView && <button className="text-button" onClick={() => onNavigate("hr-command")}>Về trung tâm HR</button>}
  </div>;
}
