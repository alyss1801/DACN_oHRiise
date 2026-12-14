"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import type { PunchMethod } from "@/features/hr/hr-demo-data";
import { effectiveAttendanceTime, latestAttendanceConfirmation, latestAttendanceExplanation } from "@/features/hr/attendance-model";
import { useLeaveDemo } from "@/features/leave/leave-demo-context";
import { effectiveLeaveEntitlement, leaveBalance } from "@/features/leave/leave-model";
import { useWfhDemo } from "@/features/wfh/wfh-demo-context";
import { useDemoData } from "@/features/demo/demo-data-context";
import { useSession } from "@/features/session/session-context";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { demoBusinessNow } from "@/lib/demo-clock";
import { useDemoClock } from "@/features/demo/demo-clock-context";
import { StatusPill, WorkflowDialog, WorkspaceHeader } from "./workspace-frame";
import { AttendanceMethods } from "./attendance-methods";
import { AttendanceCalendar, type CalendarDayStatus } from "./attendance-calendar";

const issueLabel: Record<string, string> = { none: "Hợp lệ", late: "Đi trễ", "missing-in": "Thiếu giờ vào", "missing-out": "Thiếu giờ ra", "outside-gps": "Ngoài vị trí", duplicate: "Trùng sự kiện", "shift-mismatch": "Lệch ca" };
const dateLabel = (date: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));
const attendancePages = [
  { mode: "attendance", id: "attendance", label: "Điểm danh" },
  { mode: "records", id: "attendance-records", label: "Bản ghi công" },
  { mode: "schedule", id: "schedule", label: "Lịch & quỹ" },
] as const;

export function SelfAttendanceWorkspace({ mode, initialRecordId, onNavigate }: { mode: (typeof attendancePages)[number]["mode"]; initialRecordId?: string; onNavigate: (id: string) => void }) {
  const { session } = useSession();
  const clock = useDemoClock();
  const { employees, attendance, shiftAssignments, selfPunches, attendanceAdjustments, attendanceConfirmations, attendanceExplanations, periods, leaveAdjustments, policies, punchAttendance, confirmAttendance, submitAttendanceExplanation } = useHrDemo();
  const { store: leaveStore } = useLeaveDemo();
  const { store: wfhStore } = useWfhDemo();
  const { requests } = useDemoData();
  const selfId = (session.employeeId ?? personaEmployeeIds[session.id]);
  const person = employees.find((item) => item.id === selfId);
  const [month, setMonth] = useState(attendance.find((item) => item.id === initialRecordId && item.employeeId === selfId)?.date.slice(0, 7) ?? clock.businessDate.slice(0, 7));
  const [selectedId, setSelectedId] = useState(initialRecordId ?? "");
  const [selectedDay, setSelectedDay] = useState("");
  const [reason, setReason] = useState("");
  const period = periods.find((item) => item.id === month);
  const rows = attendance.filter((item) => item.employeeId === selfId && item.date.startsWith(`${month}-`)).sort((a, b) => b.date.localeCompare(a.date));
  const ownLeave = leaveStore.requests.filter((item) => item.employeeId === selfId && (item.status === "approved" || item.status === "cancellation-pending") && item.from <= `${month}-31` && item.to >= `${month}-01`);
  const ownWfh = requests.filter((item) => item.type === "WFH" && item.employeeId === selfId && item.date.startsWith(`${month}-`));
  const today = clock.businessDate;
  const todayPunch = selfPunches.find((item) => item.employeeId === selfId && item.date === today);
  const todayRow = attendance.find((item) => item.employeeId === selfId && item.date === today);
  const punchBlocked = leaveStore.requests.some((item) => item.employeeId === selfId && ["approved", "cancellation-pending"].includes(item.status) && item.from <= today && item.to >= today) || requests.some((item) => item.type === "WFH" && item.employeeId === selfId && item.date === today && item.status === "approved");
  const selected = rows.find((item) => item.id === selectedId);
  const confirmation = selected ? latestAttendanceConfirmation(attendanceConfirmations, selected) : undefined;
  const explanation = selected ? latestAttendanceExplanation(attendanceExplanations, selected) : undefined;
  const leavePolicy = effectiveLeaveEntitlement(policies, `${month}-01`);
  const balance = selfId && leavePolicy ? leaveBalance(leaveStore, selfId, leaveAdjustments[selfId] ?? 0, leavePolicy.days, month.slice(0, 4)) : null;
  const monthOptions = [...new Set([month, today.slice(0, 7), ...periods.map((item) => item.id)])].sort().reverse();
  const periodLabel = period?.status === "reconciling" ? "Đang đối soát" : period?.status === "closed" ? "Đã chốt snapshot" : period?.status === "exported" ? "Đã xuất CSV nội bộ" : "Chưa mở kỳ";
  const selectedDayRow = rows.find((item) => item.date === selectedDay);
  const todayPeriodOpen = periods.find((item) => item.id === today.slice(0, 7))?.status === "reconciling";

  function changeMonth(next: string) {
    setMonth(next);
    setSelectedId("");
    setSelectedDay("");
  }

  function dayStatus(date: string): CalendarDayStatus | undefined {
    const row = rows.find((item) => item.date === date);
    const wfh = ownWfh.find((item) => item.date === date && item.status === "approved");
    const leave = ownLeave.some((item) => item.from <= date && item.to >= date);
    if (row && (leave || wfh)) return { tone: "attention", label: "Cần đối soát", detail: leave ? "Cần đối soát · phép/công gốc" : "Cần đối soát · WFH/công gốc" };
    if (leave) return { tone: "attention", label: "Nghỉ phép", detail: "Nghỉ phép đã duyệt" };
    if (wfh) {
      const linked = wfhStore.sessions.find((item) => item.requestId === wfh.id);
      return { tone: "remote", label: "WFH", detail: linked?.review?.decision === "confirmed" ? "WFH · đã xác nhận công" : linked?.reportSubmittedAt ? "WFH · chờ HR đối soát" : "WFH · kế hoạch/phiên" };
    }
    if (row) {
      if (row.issue !== "none") return { tone: "attention", label: issueLabel[row.issue], detail: `Ngoại lệ · ${issueLabel[row.issue]}` };
      const timeIn = effectiveAttendanceTime(row, attendanceAdjustments, "check-in");
      const timeOut = effectiveAttendanceTime(row, attendanceAdjustments, "check-out");
      const interval = timeIn && timeOut ? `${timeIn}–${timeOut}` : null;
      return { tone: "present", label: interval ?? "Đủ công", detail: interval ? `Có bản ghi công · ${interval}` : "Có bản ghi công" };
    }
    const assigned = shiftAssignments.find((item) => item.employeeId === selfId && item.date === date);
    if (assigned) {
      const swap = requests.find((item) => item.type === "Đổi ca" && item.employeeId === selfId && item.date === date && item.status === "approved" && item.shiftAssignmentId === assigned.id && item.shiftStart && item.shiftEnd);
      const interval = swap ? `${swap.shiftStart}–${swap.shiftEnd}` : `${assigned.plannedIn}–${assigned.plannedOut}`;
      return { tone: "present", label: `Ca ${interval}`, detail: `${swap ? "Đổi ca đã duyệt" : assigned.shift} · ${interval}` };
    }
    if ([0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay())) return { tone: "off", label: "Nghỉ lịch", detail: "Ngày nghỉ lịch" };
  }
  function respond(decision: "confirmed" | "disputed") {
    if (!selfId || !selected || selected.employeeId !== selfId) return;
    const result = confirmAttendance({ attendanceId: selected.id, employeeId: selfId, expectedVersion: selected.version ?? 1, decision, actorId: selfId, actor: person?.name ?? selfId, reason, at: demoBusinessNow().toISOString() });
    if (!result.ok) { toast.error(result.error); return; }
    setReason(""); toast.success(decision === "confirmed" ? "Đã xác nhận bản đối soát công." : "Đã gửi tranh chấp; HR cần đối soát lại trước khi chốt kỳ.");
  }
  function submitExplanation() {
    if (!selected) return;
    const result = submitAttendanceExplanation(selected.id, selected.version ?? 1, reason);
    if (!result.ok) { toast.error(result.error); return; }
    setReason(""); toast.success("Đã gửi giải trình đến quản lý trực tiếp; HR sẽ đối soát sau khi quản lý xác nhận.");
  }
  function punch(kind: "check-in" | "check-out", method: PunchMethod) {
    if (punchBlocked) { toast.error("Ngày này đã có nghỉ phép hoặc WFH; không điểm danh tại văn phòng."); return; }
    const result = punchAttendance(kind, method);
    if (!result.ok) { toast.error(result.error); return; }
    toast.success(kind === "check-in" ? "Đã lưu check-in mô phỏng trong demo cục bộ." : "Đã lưu check-out và tạo bản ghi công để HR đối soát.");
  }
  const periodControls = <>
    <label>Kỳ công <select value={month} onChange={(event) => changeMonth(event.target.value)}>
      {monthOptions.map((item) => <option key={item} value={item}>{item.slice(5)}/{item.slice(0, 4)}</option>)}
    </select></label>
    <span>{periodLabel}</span>
  </>;
  const selectedStatus = selectedDay ? dayStatus(selectedDay) : undefined;
  const canOpenPunch = selectedDay === today && todayPeriodOpen && !todayRow && !punchBlocked && !todayPunch?.checkOutAt;

  return <div className="page-stack hr-core self-attendance"><WorkspaceHeader title={attendancePages.find((page) => page.mode === mode)?.label ?? "Chấm công"} />
    <nav className="segment-control hr-core-tabs" aria-label="Công và lịch cá nhân">
      {attendancePages.map((page) => <button type="button" key={page.id} aria-pressed={mode === page.mode} onClick={() => onNavigate(page.id)}>{page.label}</button>)}
    </nav>
    {person && mode === "attendance" && <AttendanceMethods date={today} branch={person.branch} punch={todayPunch} row={todayRow} adjustments={attendanceAdjustments} blocked={punchBlocked} periodOpen={todayPeriodOpen} onPunch={punch} onNavigate={onNavigate} />}
    {mode === "records" && <section className="panel hr-timesheet-controls">{periodControls}</section>}
    {!person && <section className="panel"><p>Persona này chưa liên kết hồ sơ nhân sự demo. Không hiển thị bản ghi của người khác.</p></section>}
    {person && mode === "records" && <><section className="panel hr-directory self-attendance-records"><div className="hr-core-heading self-attendance-heading"><div><h2>{rows.length} bản ghi công</h2></div></div><div className="table-scroll"><table className="data-table"><thead><tr><th>Ngày</th><th>Ca</th><th>Vào / ra gốc</th><th>Vào / ra hiệu lực</th><th>Trạng thái</th><th>Phản hồi</th><th /></tr></thead><tbody>{rows.map((row) => { const response = latestAttendanceConfirmation(attendanceConfirmations, row); return <tr key={row.id}><td data-label="Ngày">{dateLabel(row.date)}</td><td data-label="Ca">{row.shift}</td><td data-label="Vào / ra gốc">{row.events.find((item) => item.kind === "check-in")?.at ?? "—"} / {row.events.find((item) => item.kind === "check-out")?.at ?? "—"}</td><td data-label="Vào / ra hiệu lực">{effectiveAttendanceTime(row, attendanceAdjustments, "check-in") ?? "—"} / {effectiveAttendanceTime(row, attendanceAdjustments, "check-out") ?? "—"}</td><td data-label="Trạng thái"><StatusPill tone={row.issue === "none" ? "success" : row.resolution === "approved" ? "blue" : "warning"}>{row.issue === "none" ? "Hợp lệ" : `${issueLabel[row.issue]} · ${row.resolution === "approved" ? "HR đã xử lý" : "Chờ HR"}`}</StatusPill></td><td data-label="Phản hồi">{response?.decision === "confirmed" ? "Đã xác nhận" : response?.decision === "disputed" ? "Đang tranh chấp" : response?.decision === "exception" ? "HR ghi ngoại lệ" : row.issue === "none" ? "—" : "Chưa phản hồi"}</td><td>{row.issue !== "none" && <button className="row-action" aria-label={`Chi tiết bản công ${dateLabel(row.date)}`} onClick={() => { setSelectedId(row.id); setReason(""); }}>Chi tiết</button>}</td></tr>; })}</tbody></table></div>{!rows.length && <p className="hr-empty">Không có bản ghi công trong kỳ này.</p>}</section>
      {selected && <WorkflowDialog open onOpenChange={(open) => { if (!open) setSelectedId(""); }} title={`${issueLabel[selected.issue]} · ${dateLabel(selected.date)}`} description={`Giờ vào / ra hiệu lực: ${effectiveAttendanceTime(selected, attendanceAdjustments, "check-in") ?? "—"} / ${effectiveAttendanceTime(selected, attendanceAdjustments, "check-out") ?? "—"}`} footer={<button className="secondary-button" onClick={() => setSelectedId("")}>Đóng</button>}><div className="self-attendance-detail">{selected.resolution === "explanation" ? explanation ? <p>Giải trình đã gửi: {explanation.text} · {explanation.status === "submitted" ? "Chờ quản lý trực tiếp" : explanation.status === "confirmed" ? "Quản lý đã xác nhận; chờ HR đối soát" : "Quản lý không xác nhận; HR cần xem căn cứ"}. {explanation.reviewReason}</p> : period?.status !== "reconciling" ? <p>Kỳ công đã đóng; không thể gửi giải trình mới.</p> : <><p>HR đang chờ giải trình của bạn. Quản lý trực tiếp sẽ xác nhận trước khi HR đối soát.</p><label>Nội dung giải trình<textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Nêu giờ làm việc và căn cứ đối chiếu (tối thiểu 10 ký tự)" /></label><button className="primary-button" disabled={reason.trim().length < 10} onClick={submitExplanation}>Gửi giải trình</button></> : confirmation ? <p>Phản hồi đã lưu: {confirmation.decision === "confirmed" ? "Đã xác nhận" : confirmation.decision === "disputed" ? "Đang tranh chấp" : "Ngoại lệ HR"} · {confirmation.actor} · {confirmation.reason || "Không ghi chú"}.</p> : selected.resolution !== "approved" ? <p>HR chưa hoàn tất đối soát; hãy kiểm tra lại sau.</p> : period?.status !== "reconciling" ? <p>Kỳ đã đóng; không thể thêm phản hồi vào bản chốt kỳ.</p> : <><p>Hãy đối chiếu giờ công. Nếu không đồng ý, nêu lý do để HR xử lý trước khi chốt kỳ.</p><label>Lý do khi tranh chấp<textarea rows={2} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Tối thiểu 8 ký tự nếu có tranh chấp" /></label><div className="hr-detail-actions"><button className="secondary-button" disabled={reason.trim().length < 8} onClick={() => respond("disputed")}>Tôi không đồng ý</button><button className="primary-button" onClick={() => respond("confirmed")}>Xác nhận kết quả</button></div></>}</div></WorkflowDialog>}</>}
    {person && mode === "schedule" && <div className="self-calendar-layout">
      <AttendanceCalendar month={month} today={today} selectedDay={selectedDay} periodControls={periodControls} onMonthChange={changeMonth} onDaySelect={setSelectedDay} dayStatus={dayStatus}>
        {selectedDay && <div className="self-calendar-detail" aria-live="polite">
          <div><strong>{dateLabel(selectedDay)}</strong>
            <p>{selectedStatus?.detail ?? (canOpenPunch ? "Ghi nhận giờ vào và giờ ra trong mục Điểm danh." : "Chưa có bản ghi công cho ngày này.")}</p>
          </div>
          {selectedDayRow && <button type="button" className="secondary-button" onClick={() => onNavigate(`attendance-records/${selectedDayRow.id}`)}>Mở bản ghi công</button>}
          {!selectedStatus && canOpenPunch && <button type="button" className="secondary-button" onClick={() => onNavigate("attendance")}>Mở điểm danh</button>}
        </div>}
      </AttendanceCalendar>
      <aside className="panel self-calendar-funds" aria-labelledby="self-calendar-funds-title">
        <h2 id="self-calendar-funds-title">Quỹ thời gian</h2>
        <dl>
          <div><dt>Phép năm khả dụng</dt><dd>{balance?.available ?? 0} ngày</dd><small>{balance?.used ?? 0} đã dùng · {balance?.reserved ?? 0} đang giữ</small></div>
          <div><dt>Đơn WFH đã duyệt trong kỳ</dt><dd>{ownWfh.filter((item) => item.status === "approved").length}</dd><small>Chưa đồng nghĩa với ngày công</small></div>
          <div><dt>Phiên WFH HR xác nhận</dt><dd>{wfhStore.sessions.filter((item) => item.employeeId === selfId && item.date.startsWith(`${month}-`) && item.review?.decision === "confirmed").length}</dd><small>Chốt kỳ mới thành snapshot</small></div>
          <div><dt>OT đã được duyệt trong kỳ</dt><dd>{requests.filter((item) => item.type === "Đăng ký OT" && item.employeeId === selfId && item.date.startsWith(`${month}-`) && item.status === "approved").reduce((sum, item) => sum + (item.overtimeHours ?? 0), 0)} giờ</dd><small>Kế hoạch OT; chưa tự tính công/lương/phép bù</small></div>
        </dl>
      </aside>
    </div>}
  </div>;
}
