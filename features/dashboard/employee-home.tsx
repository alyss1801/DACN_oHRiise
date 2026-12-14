"use client";

import { ArrowRight, CalendarDays, ClipboardCheck, Clock3, FileText, Laptop2, Plus, UsersRound } from "lucide-react";
import { useSession } from "@/features/session/session-context";
import { useDemoClock } from "@/features/demo/demo-clock-context";
import { useLeaveDemo } from "@/features/leave/leave-demo-context";
import { effectiveLeaveEntitlement, leaveBalance } from "@/features/leave/leave-model";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { useDemoData } from "@/features/demo/demo-data-context";
import { useWfhDemo } from "@/features/wfh/wfh-demo-context";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { canAccessScopedRecord } from "@/lib/authorization/engine";
import { StatusPill } from "@/features/employee/workspace-frame";

export function EmployeeHome({ onNavigate, mobileDemo = false }: { onNavigate: (id: string) => void; mobileDemo?: boolean }) {
  const { session, can } = useSession();
  const { businessDate } = useDemoClock();
  const { store: leaveStore } = useLeaveDemo();
  const { employees, attendance, selfPunches, attendanceConfirmations, attendanceExplanations, leaveAdjustments, contracts, cases, probationReviews, assets, periods, policies } = useHrDemo();
  const { requests } = useDemoData();
  const { store: wfhStore } = useWfhDemo();
  const selfId = (session.employeeId ?? personaEmployeeIds[session.id]);
  const person = employees.find((item) => item.id === selfId);
  const todayRow = attendance.find((item) => item.employeeId === selfId && item.date === businessDate);
  const todayLeave = leaveStore.requests.find((item) => item.employeeId === selfId && (item.status === "approved" || item.status === "cancellation-pending") && item.from <= businessDate && item.to >= businessDate);
  const todayPlan = requests.find((item) => item.type === "WFH" && item.employeeId === selfId && item.date === businessDate && item.status === "approved");
  const todayWfh = wfhStore.sessions.find((item) => item.requestId === todayPlan?.id);
  const leavePolicy = effectiveLeaveEntitlement(policies, businessDate);
  const leave = selfId && leavePolicy ? leaveBalance(leaveStore, selfId, leaveAdjustments[selfId] ?? 0, leavePolicy.days, businessDate.slice(0, 4)) : null;
  const ownCases = cases.filter((item) => item.employeeId === selfId && !item.completedAt && !item.cancelledAt);
  const ownContracts = contracts.filter((item) => item.employeeId === selfId).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
  const ownedAssets = assets.filter((item) => item.holderId === selfId);
  const managerTasks = selfId && can("approvals", "approve") ? leaveStore.requests.filter((item) => item.managerId === selfId && item.status === "manager-pending") : [];
  const managerTimeTasks = selfId && can("approvals", "approve") ? requests.filter((item) => ["Đăng ký OT", "Điều chỉnh chấm công"].includes(item.type) && item.approverId === selfId && item.status === "pending") : [];
  const hrAttendanceTasks = can("attendance-monitoring", "edit") ? requests.filter((item) => item.type === "Điều chỉnh chấm công" && item.status === "hr-review" && employees.some((person) => person.id === item.employeeId && canAccessScopedRecord(session, { employeeId: person.id, branch: person.branch, department: person.department }))) : [];
  const hrTasks = selfId && can("hr-leave", "approve") ? leaveStore.requests.filter((item) => item.hrReviewerId === selfId && (item.status === "hr-pending" || item.status === "cancellation-pending")) : [];
  const probationManagerTasks = selfId && can("probation", "edit") ? probationReviews.filter((item) => item.managerId === selfId && item.status === "assigned") : [];
  const probationHrTasks = can("probation", "approve") ? probationReviews.filter((item) => item.status === "evaluated" && employees.some((person) => person.id === item.employeeId && canAccessScopedRecord(session, { employeeId: person.id, branch: person.branch, department: person.department }))) : [];
  const pendingOwnConfirmations = attendance.filter((item) => item.employeeId === selfId && item.issue !== "none" && item.resolution === "approved" && periods.find((period) => period.id === item.date.slice(0, 7))?.status === "reconciling" && !attendanceConfirmations.some((entry) => entry.attendanceId === item.id && entry.attendanceVersion === (item.version ?? 1)));
  const pendingOwnExplanations = attendance.filter((item) => item.employeeId === selfId && item.resolution === "explanation" && !attendanceExplanations.some((entry) => entry.attendanceId === item.id && entry.attendanceVersion === (item.version ?? 1)));
  const managerExplanations = attendanceExplanations.filter((item) => item.managerId === selfId && item.status === "submitted");
  const todayStatus = todayLeave ? "Nghỉ phép đã duyệt" : todayWfh?.review?.decision === "confirmed" ? "WFH · HR đã xác nhận" : todayWfh?.reportSubmittedAt ? "WFH · chờ HR đối soát" : todayWfh?.checkOutAt ? "WFH · chờ nộp báo cáo" : todayWfh ? "WFH · đang trong phiên" : todayPlan ? "WFH · kế hoạch đã duyệt" : todayRow ? todayRow.issue === "none" ? "Có bản ghi công" : "Công có ngoại lệ" : selfPunches.some((item) => item.employeeId === selfId && item.date === businessDate && !item.checkOutAt) ? "Đang làm · check-in demo" : "Chưa có bản ghi demo";
  const tasks = [
    ...(managerTasks.length ? [{ title: `${managerTasks.length} đơn nghỉ chờ quản lý`, detail: "Đúng tuyến duyệt được chụp lúc gửi đơn.", route: "approvals/leave" }] : []),
    ...(managerTimeTasks.length ? [{ title: `${managerTimeTasks.length} đơn OT/điều chỉnh chờ tôi`, detail: "Xem bản công hoặc kế hoạch OT trước khi xác nhận.", route: "approvals" }] : []),
    ...(hrAttendanceTasks.length ? [{ title: `${hrAttendanceTasks.length} đơn điều chỉnh chờ HR`, detail: "Quản lý đã xác nhận; cần đối soát giờ vào/ra.", route: `attendance-monitoring/exceptions/${hrAttendanceTasks[0].date.slice(0, 7)}/all/${hrAttendanceTasks[0].attendanceId}` }] : []),
    ...(hrTasks.length ? [{ title: `${hrTasks.length} đơn nghỉ chờ HR`, detail: "Kiểm tra số dư và bước duyệt cuối.", route: "hr-leave/pending" }] : []),
    ...(probationManagerTasks.length ? [{ title: `${probationManagerTasks.length} đánh giá thử việc chờ tôi`, detail: "Nộp nhận xét có căn cứ cho HR.", route: "team-probation" }] : []),
    ...(probationHrTasks.length ? [{ title: `${probationHrTasks.length} đánh giá thử việc chờ HR`, detail: "Quyết định tiếp tục hoặc offboarding.", route: "hr-probation" }] : []),
    ...(pendingOwnConfirmations.length ? [{ title: `${pendingOwnConfirmations.length} bản công chờ tôi xác nhận`, detail: "Kiểm tra kết quả HR trước khi chốt kỳ.", route: "attendance" }] : []),
    ...(pendingOwnExplanations.length ? [{ title: `${pendingOwnExplanations.length} ngoại lệ công cần giải trình`, detail: "Gửi căn cứ cho quản lý trực tiếp trước khi HR đối soát.", route: `attendance/${pendingOwnExplanations[0].id}` }] : []),
    ...(managerExplanations.length ? [{ title: `${managerExplanations.length} giải trình công chờ tôi`, detail: "Xác nhận hoặc từ chối có lý do để HR tiếp tục đối soát.", route: "team" }] : []),
    ...(todayWfh?.checkOutAt && !todayWfh.reportSubmittedAt ? [{ title: "Nộp báo cáo WFH", detail: "Báo cáo sau phiên làm việc là căn cứ HR đối soát.", route: `ai-wfh/${todayPlan?.id}` }] : []),
    ...ownCases.flatMap((item) => item.kind === "onboarding" && item.tasks.some((task) => task.id === "asset" && !task.doneAt) ? [{ title: "Xác nhận tài sản được bàn giao", detail: `Quy trình ${item.id} đang chờ hoàn tất.`, route: "profile" }] : []),
  ];
  const date = new Date(`${businessDate}T12:00:00+07:00`);
  const dayLabel = new Intl.DateTimeFormat("vi-VN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" }).format(date);
  const resources = [
    { label: "Hồ sơ và nhiệm vụ", value: `${ownCases.length} quy trình mở`, icon: ClipboardCheck, route: "profile", visible: can("profile") },
    { label: "Hợp đồng", value: ownContracts[0]?.id ?? "Chưa có", icon: FileText, route: "contracts", visible: can("contracts") },
    { label: "Tài sản đang giữ", value: `${ownedAssets.length} tài sản`, icon: Laptop2, route: "profile", visible: can("profile") },
    { label: "Lịch & quỹ thời gian", value: `Kỳ ${businessDate.slice(0, 7)}`, icon: CalendarDays, route: "schedule", visible: can("attendance") },
  ];
  return (
    <div className="home-core personal-overview">
      <header className="overview-heading">
        <div><p><CalendarDays size={15} aria-hidden="true" /><time dateTime={businessDate}>{dayLabel}</time></p><h1>Hôm nay</h1>{person && <span>{person.name} <i>·</i> {person.position}</span>}</div>
        {mobileDemo ? <button className="primary-button" onClick={() => onNavigate("ai-wfh")}><CalendarDays size={17} /> Đơn WFH</button>
          : can("approvals", "create") && <button className="primary-button" onClick={() => onNavigate("approvals/leave/new")}><Plus size={17} /> Tạo đơn nghỉ</button>}
      </header>
      <div className="overview-layout">
        <div className="overview-main">
          <section className="panel overview-attendance" aria-labelledby="overview-work-title">
            <div className="overview-section-label"><span className="workspace-title-icon" data-tone="emerald"><Clock3 size={19} aria-hidden="true" /></span><h2 id="overview-work-title">Chấm công hôm nay</h2></div>
            <div className="overview-work-body">
              <div><strong>{person ? todayStatus.replace(" · check-in demo", "").replace("Chưa có bản ghi demo", "Chưa có bản ghi công") : "Tài khoản chưa liên kết hồ sơ nhân sự"}</strong>
                {person && <button className="secondary-button" onClick={() => onNavigate("attendance")}>Mở chấm công <ArrowRight size={15} /></button>}
                {!person && can("admin-overview") && <button className="secondary-button" onClick={() => onNavigate("admin-overview")}>Quản trị hệ thống <ArrowRight size={15} /></button>}
              </div>
              <div className="overview-day" aria-hidden="true"><span>Tháng {Number(businessDate.slice(5, 7))}</span><strong>{businessDate.slice(-2)}</strong></div>
            </div>
          </section>
          <section className="panel overview-tasks" aria-labelledby="overview-tasks-title">
            <div className="overview-section-label"><span className="workspace-title-icon" data-tone="amber"><ClipboardCheck size={19} aria-hidden="true" /></span><h2 id="overview-tasks-title">Việc cần xử lý</h2><b>{tasks.length}</b></div>
            {tasks.length ? <div className="overview-rows">{tasks.map((item) => <button key={`${item.title}-${item.route}`} onClick={() => onNavigate(item.route)}><span><strong>{item.title}</strong><small>{item.detail}</small></span><ArrowRight size={15} /></button>)}</div> : <p className="overview-empty">Bạn chưa có việc nào đang chờ xử lý.</p>}
            {can("approvals") && <button className="row-action" onClick={() => onNavigate("approvals")}>Xem yêu cầu & phê duyệt <ArrowRight size={15} /></button>}
          </section>
        </div>
        <div className="overview-side">
          {person && <>
            <section className="panel overview-leave" aria-labelledby="overview-leave-title">
              <div className="overview-section-label"><span className="workspace-title-icon" data-tone="rose"><CalendarDays size={19} aria-hidden="true" /></span><h2 id="overview-leave-title">Quỹ phép năm</h2></div>
              {leave ? <><div className="overview-leave-total"><strong>{leave.available}</strong><span>ngày khả dụng</span></div><dl><div><dt>Đã dùng</dt><dd>{leave.used} ngày</dd></div><div><dt>Đang giữ</dt><dd>{leave.reserved} ngày</dd></div></dl></> : <p className="overview-empty">Chưa xác định được quỹ phép hiện hành.</p>}
              <button className="row-action" onClick={() => onNavigate("approvals/leave")}>Xem đơn nghỉ <ArrowRight size={15} /></button>
            </section>
            <section className="panel overview-resources" aria-labelledby="overview-resources-title">
              <div className="overview-section-label"><span className="workspace-title-icon"><UsersRound size={19} aria-hidden="true" /></span><h2 id="overview-resources-title">Hồ sơ công việc</h2></div>
              <div className="overview-person"><span>{person.department} · {person.branch}</span><StatusPill tone={person.status === "inactive" ? "neutral" : person.status === "probation" ? "blue" : "success"}>{person.status === "probation" ? "Thử việc" : person.status === "inactive" ? "Đã nghỉ" : "Đang làm việc"}</StatusPill></div>
              <div className="overview-rows">{resources.filter((item) => item.visible).map(({ label, value, icon: Icon, route }) => <button key={label} onClick={() => onNavigate(route)}><Icon size={16} aria-hidden="true" /><span><strong>{label}</strong><small>{value}</small></span><ArrowRight size={14} /></button>)}</div>
            </section>
          </>}
          {!person && <section className="panel overview-resources"><div className="overview-section-label"><span className="workspace-title-icon"><UsersRound size={19} aria-hidden="true" /></span><h2>Tài khoản</h2></div><div className="overview-rows"><button onClick={() => onNavigate("profile")}><span><strong>{session.label}</strong><small>Hồ sơ của tôi</small></span><ArrowRight size={15} /></button></div></section>}
        </div>
      </div>
    </div>
  );
}
