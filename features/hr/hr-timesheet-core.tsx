"use client";

import { useState } from "react";
import { ArrowRight, Download, FileCheck2 } from "lucide-react";
import { toast } from "sonner";
import { useLeaveDemo } from "@/features/leave/leave-demo-context";
import { useWfhDemo } from "@/features/wfh/wfh-demo-context";
import { useSession } from "@/features/session/session-context";
import { canAccessScopedRecord } from "@/lib/authorization/engine";
import { useHrDemo } from "./hr-demo-context";
import { hrDate, hrToday } from "./hr-demo-data";
import type { HrAttendance } from "./hr-demo-data";
import { approvedLeaveDates, latestAttendanceConfirmation } from "./attendance-model";
import { internalTimesheetCsv, prepareInternalTimesheetRows } from "./internal-timesheet-export";
import { WfhReconciliationPanel } from "./wfh-reconciliation-panel";

export function HrTimesheetWorkspace({ moduleId, onNavigate }: { moduleId: string; onNavigate: (id: string) => void }) {
  const { attendance, attendanceConfirmations, employees, periods, openPeriod, closePeriod, reopenPeriod } = useHrDemo(); const { store: leaveStore } = useLeaveDemo(); const { store: wfhStore } = useWfhDemo(); const { can, session } = useSession();
  const [, initialMonth, initialBranch, encodedDepartment] = moduleId.split("/");
  const [month, setMonth] = useState(initialMonth || "2026-09"); const [branch, setBranch] = useState(initialBranch === "all" ? "" : initialBranch ?? ""); const [department, setDepartment] = useState(new URLSearchParams(`value=${encodedDepartment ?? ""}`).get("value") ?? ""); const [view, setView] = useState<"grid" | "wfh">("grid"); const [selected, setSelected] = useState<{ employeeId: string; day: number } | null>(null); const [confirm, setConfirm] = useState(false); const [reopen, setReopen] = useState(false); const [reason, setReason] = useState("");
  const [showOpen, setShowOpen] = useState(false); const [newMonth, setNewMonth] = useState(hrToday().slice(0, 7));
  const scoped = employees.filter((person) => canAccessScopedRecord(session, { employeeId: person.id, branch: person.branch, department: person.department }));
  const people = scoped.filter((item) => (!branch || item.branch === branch) && (!department || item.department === department) && (attendance.some((row) => row.employeeId === item.id && row.date.startsWith(month)) || leaveStore.requests.some((request) => request.employeeId === item.id && (request.status === "approved" || request.status === "cancellation-pending") && request.from <= `${month}-31` && request.to >= `${month}-01`) || wfhStore.sessions.some((entry) => entry.employeeId === item.id && entry.date.startsWith(`${month}-`))));
  const period = periods.find((item) => item.id === month); const snapshot = period?.status !== "reconciling" ? period?.snapshots?.at(-1) : undefined; const rows = attendance.filter((item) => item.date.startsWith(month) && scoped.some((person) => person.id === item.employeeId)); const unresolved = rows.filter((item) => item.issue !== "none" && item.resolution !== "approved"); const pendingConfirmations = rows.filter((item) => item.issue !== "none" && item.resolution === "approved" && !["confirmed", "exception"].includes(latestAttendanceConfirmation(attendanceConfirmations, item)?.decision ?? ""));
  const totalDays = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate(); const days = Array.from({ length: totalDays }, (_, index) => index + 1);
  const lastDay = `${month}-${String(totalDays).padStart(2, "0")}`;
  const record = (employeeId: string, day: number) => rows.find((item) => item.employeeId === employeeId && item.date === `${month}-${String(day).padStart(2, "0")}`);
  const isLeave = (name: string, day: number) => { const date = `${month}-${String(day).padStart(2, "0")}`; const employeeId = employees.find((item) => item.name === name)?.id; return snapshot ? snapshot.leaveDates.some((item) => item.employeeId === employeeId && item.date === date) : leaveStore.requests.some((item) => item.employeeId === employeeId && (item.status === "approved" || item.status === "cancellation-pending") && item.from <= date && item.to >= date); };
  const wfhDay = (employeeId: string, day: number) => { const date = `${month}-${String(day).padStart(2, "0")}`; return snapshot ? snapshot.wfhDays?.some((item) => item.employeeId === employeeId && item.date === date) : wfhStore.sessions.some((item) => item.employeeId === employeeId && item.date === date && item.review?.decision === "confirmed"); };
  const cell = (personName: string, row?: HrAttendance, day?: number) => isLeave(personName, day ?? 0) ? "P" : row ? row.issue === "none" ? "C" : row.resolution !== "approved" || latestAttendanceConfirmation(attendanceConfirmations, row)?.decision === "disputed" ? "!" : latestAttendanceConfirmation(attendanceConfirmations, row) ? "✓" : "?" : wfhDay(employees.find((item) => item.name === personName)?.id ?? "", day ?? 0) ? "W" : "·";
  const selectedRow = selected ? record(selected.employeeId, selected.day) : undefined; const selectedPerson = selected ? employees.find((item) => item.id === selected.employeeId) : undefined;
  const pendingWfh = wfhStore.sessions.filter((item) => item.date.startsWith(`${month}-`) && !item.review && scoped.some((person) => person.id === item.employeeId)).length;
  const wfhCount = wfhStore.sessions.filter((item) => item.date.startsWith(`${month}-`) && scoped.some((person) => person.id === item.employeeId && (!branch || person.branch === branch) && (!department || person.department === department))).length;
  const canCloseCompanyPeriod = can("timesheets", "approve") && session.effectiveScope === "company";
  const closingReasons = [
    unresolved.length ? `${unresolved.length} ngoại lệ cần xử lý` : "",
    pendingConfirmations.length ? `${pendingConfirmations.length} ngoại lệ chờ xác nhận công` : "",
    pendingWfh ? `${pendingWfh} phiên WFH chờ HR đối soát` : "",
    lastDay >= hrToday() ? "Kỳ công chưa kết thúc" : "",
    !rows.length ? "Kỳ này chưa có bản ghi công" : "",
  ].filter(Boolean);
  const exceptionRoute = (id = "") => `attendance-monitoring/exceptions/${month}/${branch || "all"}/${id || "all"}/${encodeURIComponent(department)}`;
  const exceptionCount = unresolved.length || pendingConfirmations.length;
  const canOpenExceptions = can("attendance-monitoring");
  const close = () => { if (closePeriod(month, session.label, approvedLeaveDates(leaveStore.requests, month))) { setConfirm(false); toast.success(`Đã chốt kỳ công ${month} trong Demo Mode.`); } else toast.error("Kỳ chưa kết thúc, còn ngoại lệ/WFH chưa đối soát hoặc dữ liệu trùng."); };
  const download = () => { if (!snapshot) return; const allowedEmployees = employees.filter((person) => scoped.some((item) => item.id === person.id) && (!department || person.department === department)); const csv = internalTimesheetCsv(prepareInternalTimesheetRows(snapshot, allowedEmployees, month, branch).filter((item) => allowedEmployees.some((person) => person.id === item.employeeId))); const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `oHRiise-bang-cong-${month}-v${snapshot.version}.csv`; anchor.click(); URL.revokeObjectURL(url); toast.success("Đã xuất snapshot bảng công demo."); };
  return <div className="page-stack hr-core">
    <section className="panel hr-timesheet-toolbar" aria-label="Bộ lọc và quản lý kỳ công">
      <div className="hr-timesheet-toolbar-row">
        <div className="hr-timesheet-controls">
          <label>Kỳ công <select value={month} onChange={(event) => { setMonth(event.target.value); setSelected(null); setView("grid"); }}>{[...periods].sort((a, b) => b.id.localeCompare(a.id)).map((item) => <option key={item.id} value={item.id}>{item.id.slice(5)}/{item.id.slice(0, 4)}</option>)}</select></label>
          <label>Chi nhánh <select value={branch} onChange={(event) => setBranch(event.target.value)}><option value="">Mọi chi nhánh trong phạm vi</option>{[...new Set(scoped.map((item) => item.branch))].map((item) => <option key={item}>{item}</option>)}</select></label>
          <label>Phòng ban <select value={department} onChange={(event) => setDepartment(event.target.value)}><option value="">Mọi phòng ban</option>{[...new Set(scoped.map((item) => item.department))].map((item) => <option key={item}>{item}</option>)}</select></label>
        </div>
        {(canCloseCompanyPeriod || can("timesheets", "export")) && <div className="hr-toolbar-actions" role="group" aria-label="Tác vụ kỳ công">
          {canCloseCompanyPeriod && <button className="secondary-button" aria-expanded={showOpen} onClick={() => setShowOpen((value) => !value)}>Mở kỳ mới</button>}
          {can("timesheets", "export") && <button className="secondary-button" disabled={!snapshot} title={!snapshot ? "Chỉ xuất sau khi có snapshot kỳ đã chốt" : undefined} onClick={download}><Download size={14} /> Xuất CSV</button>}
          {canCloseCompanyPeriod && period && period.status !== "reconciling" && <button className="secondary-button" onClick={() => setReopen(true)}>Mở lại kỳ công</button>}
        </div>}
      </div>
      <div className="hr-timesheet-status">
        <div>
          <strong>Kỳ {month} · {!period ? "Chưa mở" : period.status === "reconciling" ? "Đang đối soát" : "Đã chốt"}</strong>
          {period?.status === "reconciling" && closingReasons.length > 0 && <p id="timesheet-closing-reasons">{closingReasons.join(" · ")}.</p>}
          {snapshot && <p>Bản chốt v{snapshot.version} · CSV theo phạm vi đã chọn.</p>}
        </div>
        <div className="hr-toolbar-actions">
          {canOpenExceptions && period && <button className={period.status === "reconciling" && exceptionCount ? "primary-button" : "secondary-button"} onClick={() => onNavigate(exceptionRoute())}>{period.status === "reconciling" && exceptionCount ? unresolved.length ? `Xử lý ${unresolved.length} ngoại lệ` : "Xem ngoại lệ chờ xác nhận" : "Xem ngoại lệ"} <ArrowRight size={14} /></button>}
          {period?.status === "reconciling" && pendingWfh > 0 && <button className={exceptionCount ? "secondary-button" : "primary-button"} onClick={() => { if (!wfhCount) { setBranch(""); setDepartment(""); } setSelected(null); setView("wfh"); }}>Đối soát WFH ({pendingWfh})</button>}
          {canCloseCompanyPeriod && period?.status === "reconciling" && <button className={closingReasons.length ? "secondary-button" : "primary-button"} disabled={closingReasons.length > 0} aria-describedby={closingReasons.length ? "timesheet-closing-reasons" : undefined} onClick={() => setConfirm(true)}><FileCheck2 size={14} /> Chốt kỳ công</button>}
        </div>
      </div>
      <p className="hr-timesheet-legend"><b>C</b> hợp lệ · <b>W</b> WFH xác nhận · <b>P</b> phép · <b>!</b> ngoại lệ/tranh chấp · <b>?</b> chờ xác nhận · <b>✓</b> đã đối soát</p>
      {showOpen && <section className="hr-inline-confirm"><div><strong>Mở kỳ công mới</strong><p>Tạo một kỳ đối soát cục bộ; không phát sinh bảng lương hoặc kết nối MISA.</p><input aria-label="Tháng mở kỳ công" type="month" value={newMonth} onChange={(event) => setNewMonth(event.target.value)} /></div><button className="secondary-button" onClick={() => setShowOpen(false)}>Hủy</button><button className="primary-button" disabled={!newMonth || periods.some((item) => item.id === newMonth)} onClick={() => { if (!openPeriod(newMonth)) { toast.error("Không thể mở kỳ; kiểm tra mã tháng hoặc kỳ đã tồn tại."); return; } setMonth(newMonth); setSelected(null); setShowOpen(false); toast.success(`Đã mở kỳ công ${newMonth} trong demo.`); }}>Mở kỳ</button></section>}
      {confirm && <section className="hr-inline-confirm"><div><strong>Chốt kỳ công {month}?</strong><p>Đã xử lý toàn bộ ngoại lệ. Sau khi chốt, hệ thống giữ snapshot công v{period?.version ?? 1}; CSV nội bộ lấy từ bản này, không gửi MISA.</p></div><button className="secondary-button" onClick={() => setConfirm(false)}>Hủy</button><button className="primary-button" onClick={close}>Xác nhận chốt</button></section>}
      {reopen && <section className="hr-inline-confirm"><div><strong>Mở lại kỳ công {month}</strong><p>Bắt buộc ghi lý do để lưu vết; file đã xuất trước đó vẫn giữ lịch sử.</p><textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Lý do mở lại (tối thiểu 8 ký tự)" /></div><button className="secondary-button" onClick={() => setReopen(false)}>Hủy</button><button className="primary-button" disabled={reason.trim().length < 8} onClick={() => { if (!reopenPeriod(month, reason)) { toast.error("Không thể mở lại kỳ; kiểm tra trạng thái."); return; } setReopen(false); setReason(""); toast.success("Đã mở lại kỳ công demo."); }}>Xác nhận</button></section>}
    </section>
    {wfhCount > 0 && <nav className="segment-control hr-core-tabs" aria-label="Chế độ xem bảng công"><button className={view === "grid" ? "active" : ""} aria-pressed={view === "grid"} onClick={() => setView("grid")}>Lưới công tháng</button><button className={view === "wfh" ? "active" : ""} aria-pressed={view === "wfh"} onClick={() => { setSelected(null); setView("wfh"); }}>Đối soát WFH ({pendingWfh} chờ)</button></nav>}
    {view === "wfh" && wfhCount > 0 && <WfhReconciliationPanel month={month} branch={branch} department={department} />}
    {!selected && (view === "grid" || !wfhCount) && <section className="panel hr-timesheet-panel"><div className="hr-core-heading"><div><h2>{people.length} nhân sự · tháng {month.slice(5)}/{month.slice(0, 4)}</h2></div></div><div className="hr-timesheet-scroll"><table className="hr-timesheet-grid"><thead><tr><th>Nhân sự</th><th>Hợp lệ</th><th>Phép</th><th>Lỗi</th>{days.map((day) => <th key={day}>{day}</th>)}</tr></thead><tbody>{people.map((person) => { const own = rows.filter((item) => item.employeeId === person.id); return <tr key={person.id}><th><strong>{person.name}</strong><small>{person.id} · {person.department}</small></th><td>{own.filter((item) => (item.issue === "none" || item.resolution === "approved") && !isLeave(person.name, Number(item.date.slice(-2)))).length + days.filter((day) => wfhDay(person.id, day) && !record(person.id, day) && !isLeave(person.name, day)).length}</td><td>{days.filter((day) => isLeave(person.name, day)).length}</td><td>{own.filter((item) => item.issue !== "none" && item.resolution !== "approved").length}</td>{days.map((day) => { const item = record(person.id, day); const label = cell(person.name, item, day); return <td key={day}><button className={label === "!" ? "issue" : label === "P" ? "leave" : label === "✓" || label === "W" ? "resolved" : ""} title={`${person.name} · ${day}/${month.slice(5)} · ${label}`} onClick={() => setSelected({ employeeId: person.id, day })}>{label}</button></td>; })}</tr>; })}</tbody></table></div>{!people.length && <p className="hr-empty">Không có nhân sự có dữ liệu trong kỳ và phạm vi này.</p>}</section>}
    {selected && <section className="panel hr-timesheet-day"><div><button className="hr-back" onClick={() => setSelected(null)}>← Trở lại bảng công</button><strong>{selectedPerson?.name} · {hrDate(`${month}-${String(selected.day).padStart(2, "0")}`)}</strong><p>{isLeave(selectedPerson?.name ?? "", selected.day) ? "Nghỉ phép đã duyệt" : selectedRow ? `${selectedRow.shift} · ${selectedRow.events.map((event) => `${event.kind === "check-in" ? "Vào" : "Ra"} ${event.at}`).join(" · ")} · ${selectedRow.issue === "none" ? "Hợp lệ" : `Ngoại lệ ${selectedRow.issue} (${selectedRow.resolution})`}` : wfhDay(selected.employeeId, selected.day) ? "Phiên WFH đã được HR xác nhận; nguồn là đơn, check-in/out và báo cáo ngày." : "Không có lịch công được ghi nhận."}</p></div>{selectedRow?.issue !== "none" && selectedRow && <button className="secondary-button" onClick={() => onNavigate(exceptionRoute(selectedRow.id))}>Mở đúng ngoại lệ</button>}</section>}
  </div>;
}
