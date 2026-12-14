"use client";

import { useMemo, useState } from "react";
import {
  BarChart3,
  Banknote,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Database,
  FileClock,
  FileQuestion,
  Inbox,
  Laptop2,
  ListChecks,
  ReceiptText,
  Search,
  Send,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { SemanticIcon, type IconTone } from "@/components/semantic-icon";
import {
  useDemoData,
  type BusinessRequest,
  type BusinessRequestStatus,
  type BusinessRequestType,
} from "@/features/demo/demo-data-context";
import { FormField, StatusPill, WorkflowDialog, WorkspaceHeader } from "@/features/employee/workspace-frame";
import { useSession } from "@/features/session/session-context";
import { can } from "@/lib/authorization/engine";
import { canAccessScopedRecord } from "@/lib/authorization/engine";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { demoBusinessDate } from "@/lib/demo-clock";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { useLeaveDemo } from "@/features/leave/leave-demo-context";
import { validateWfhPlan, wfhMonthlyQuota } from "@/features/wfh/wfh-plan-model";
import { validateAttendanceRequest } from "@/features/hr/attendance-request-model";
import { useConnectedRequests } from "@/components/backend-demo/connected-workspaces";
import { nextWfhDate, WfhRequestDialog } from "@/components/backend-demo/backend-demo";
import { clientCommandKey } from "@/lib/client-command-key";
import { LeaveWorkspace } from "@/features/leave/leave-workspace";
import { LeaveRequestDialog } from "@/features/leave/leave-request-dialog";

type ApprovalView = "create" | "center" | "analytics" | "data";
type CenterFolder = "todo" | "done" | "cc" | "sent";
type RequestCategory = "all" | "attendance" | "finance" | "timeoff";

type RequestTemplate = {
  id: "adjustment" | "overtime" | "expense" | "wfh" | "leave" | "swap";
  label: string;
  shortLabel: string;
  description: string;
  category: Exclude<RequestCategory, "all">;
  type: BusinessRequestType;
  prefix: string;
  icon: LucideIcon;
  tone: IconTone;
};

const requestTemplates: RequestTemplate[] = [
  { id: "adjustment", label: "Điều chỉnh Clock-in/out", shortLabel: "Điều chỉnh", description: "Bổ sung hoặc sửa thời gian điểm danh", category: "attendance", type: "Điều chỉnh chấm công", prefix: "ATT-2026", icon: FileClock, tone: "emerald" },
  { id: "overtime", label: "Đăng ký OT", shortLabel: "OT", description: "Đăng ký thời gian và công việc làm thêm", category: "attendance", type: "Đăng ký OT", prefix: "OT-2026", icon: Clock3, tone: "amber" },
  { id: "expense", label: "Xin chi tiền", shortLabel: "Kinh phí", description: "Đề nghị duyệt kinh phí hoặc hoàn ứng", category: "finance", type: "Chi phí", prefix: "EXP-2026", icon: Banknote, tone: "amber" },
  { id: "wfh", label: "Đơn WFH", shortLabel: "Remote", description: "Đăng ký làm việc từ xa", category: "timeoff", type: "WFH", prefix: "WFH-2026", icon: Laptop2, tone: "blue" },
  { id: "leave", label: "Đơn nghỉ phép", shortLabel: "Nghỉ phép", description: "Phép năm hoặc nghỉ không lương", category: "timeoff", type: "Nghỉ phép", prefix: "LV-2026", icon: CalendarDays, tone: "rose" },
  { id: "swap", label: "Đổi giờ ca", shortLabel: "Đổi ca", description: "Đề nghị đổi giờ ca đã phân công", category: "attendance", type: "Đổi ca", prefix: "SWAP-2026", icon: CalendarDays, tone: "amber" },
];

// Leave has its own ID-based workflow; do not mix legacy free-text leave rows into this inbox.
const activeTemplates = requestTemplates.filter((item) => ["adjustment", "overtime", "wfh", "leave", "swap"].includes(item.id));
const supportedTypes: BusinessRequestType[] = [...activeTemplates.filter((item) => item.id !== "leave").map((item) => item.type), "Nghỉ việc"];
const submittedFormat = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function submittedLabel(request: BusinessRequest) {
  const raw = request.submittedAt ?? request.submitted;
  const date = /^\d{4}-\d{2}-\d{2}T/.test(raw) ? new Date(raw) : null;
  return date && Number.isFinite(date.getTime()) ? submittedFormat.format(date) : request.submitted;
}

export function ApprovalMiniappWorkspace({ moduleId, onNavigate, remoteOnly = false }: { moduleId: string; onNavigate: (id: string) => void; remoteOnly?: boolean }) {
  const [, routeType, routeAction] = moduleId.split("/");
  const leaveEntry = routeType === "leave";
  const initialRequestId = routeType === "inbox" || (routeType === "wfh" && routeAction !== "new") ? routeAction : undefined;
  const { session, backendUser } = useSession();
  const connected = useConnectedRequests(Boolean(backendUser));
  const { employees, attendance, shiftAssignments, periods, policies } = useHrDemo();
  const { store: leaveStore } = useLeaveDemo();
  const { requests, addBusinessRequest, decideBusinessRequest } = useDemoData();
  const canApprove = backendUser?.allowedCodes.includes("leave.approve") ?? can(session, "approvals", "approve");
  const canReviewConnectedWfh = backendUser?.allowedCodes.includes("leave.approve") ?? false;
  const selfId = (session.employeeId ?? personaEmployeeIds[session.id]);
  const me = employees.find((item) => item.id === selfId);
  const isOwn = (item: BusinessRequest) => item.employeeId ? item.employeeId === selfId : item.employee === me?.name;
  const canDecide = (item: BusinessRequest) => Boolean(selfId && item.approverId === selfId && !isOwn(item) &&
    (!remoteOnly || item.type === "WFH") &&
    (backendUser && item.type === "WFH" ? canReviewConnectedWfh : canApprove));
  const scopedRequests = useMemo(
    () => (backendUser ? connected.state?.requests ?? requests : requests)
      .filter((item) => {
        const person = employees.find((entry) => entry.id === item.employeeId || entry.name === item.employee);
        const canReview = backendUser && item.type === "WFH" ? canReviewConnectedWfh : canApprove;
        return person && (person.id === selfId || (canReview && item.approverId === selfId && canAccessScopedRecord(session, { employeeId: person.id, branch: person.branch, department: person.department, managerId: person.managerId })));
      }),
    [backendUser, canApprove, canReviewConnectedWfh, connected.state, employees, requests, selfId, session],
  );
  const approvalRequests = useMemo(
    () => scopedRequests.filter((item) => supportedTypes.includes(item.type)),
    [scopedRequests],
  );
  const pendingCount = approvalRequests.filter((item) => item.status === "pending" && canDecide(item)).length;
  const pendingLeave = canApprove ? leaveStore.requests.filter((item) => item.status === "manager-pending" && item.managerId === selfId && item.employeeId !== selfId).length : 0;
  const openLeaveForm = !remoteOnly && leaveEntry && routeAction === "new";
  const [view, setView] = useState<ApprovalView>(routeType === "inbox" || leaveEntry && !openLeaveForm || routeType === "wfh" && routeAction !== "new" || moduleId === "approvals" && session.id === "team-lead" ? "center" : "create");
  const [centerSection, setCenterSection] = useState<"general" | "personal-leave" | "pending-leave" | "leave-record" | null>(
    leaveEntry && !openLeaveForm ? routeAction === "pending" ? "pending-leave" : routeAction && routeAction !== "new" ? "leave-record" : "personal-leave" : null,
  );
  const [leaveRequestId, setLeaveRequestId] = useState(leaveEntry && !openLeaveForm && routeAction !== "pending" && routeAction !== "new" ? routeAction : undefined);
  const [folder, setFolder] = useState<CenterFolder | null>(null);
  const [centerType, setCenterType] = useState<BusinessRequestType | "all">(routeType === "wfh" && routeAction !== "new" ? "WFH" : "all");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<RequestCategory>("all");
  const [template, setTemplate] = useState<RequestTemplate | null>(
    activeTemplates.find((item) => item.id === routeType && (!remoteOnly || item.id === "wfh") && ((item.id !== "leave" && item.id !== "wfh") || routeAction === "new")) ?? null,
  );
  const [requestDate, setRequestDate] = useState(demoBusinessDate());
  const [requestDetail, setRequestDetail] = useState("");
  const [requestOption, setRequestOption] = useState(routeType === "overtime" ? "2 giờ" : "Cả ngày");
  const [correctionIn, setCorrectionIn] = useState("");
  const [correctionOut, setCorrectionOut] = useState("");
  const [shiftStart, setShiftStart] = useState("");
  const [shiftEnd, setShiftEnd] = useState("");
  const [amount, setAmount] = useState("");
  const [selectedId, setSelectedId] = useState(initialRequestId ?? "");
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const [decisionNote, setDecisionNote] = useState("");
  const quota = me ? wfhMonthlyQuota(policies, requestDate) : null;
  const attendanceRow = attendance.find((item) => item.employeeId === selfId && item.date === requestDate);
  const assignedShift = shiftAssignments.find((item) => item.employeeId === selfId && item.date === requestDate);
  const usedQuota = me ? requests.filter((item) => item.type === "WFH" && item.employeeId === me.id && item.date.startsWith(requestDate.slice(0, 7)) && item.status !== "rejected").length : 0;

  const visibleTemplates = activeTemplates.filter((item) => (
    (category === "all" || item.category === category)
    && `${item.label} ${item.description}`.toLowerCase().includes(query.toLowerCase())
  ));

  const selected = approvalRequests.find((item) => item.id === selectedId);
  const connectedTemplate = Boolean(backendUser && template?.id === "wfh");
  const canCreateConnectedWfh = backendUser?.role === "employee" && backendUser.allowedCodes.includes("leave.self.request");
  const currentFolder = folder ?? (selected ? folderFor(selected, isOwn(selected)) : canApprove || canReviewConnectedWfh ? "todo" : "sent");
  const section = centerSection ?? (!initialRequestId && currentFolder === "todo" && pendingLeave > 0 && !pendingCount ? "pending-leave" : "general");
  const centerRequests = centerType === "all" ? approvalRequests : approvalRequests.filter((item) => item.type === centerType);
  const leaveWorkspace = <LeaveWorkspace key={`${section}-${leaveRequestId ?? ""}`} moduleId={leaveRequestId && section !== "pending-leave" ? `approvals/leave/${leaveRequestId}` : "approvals/leave"} onNavigate={onNavigate}
    personalQueue={section === "personal-leave" ? "personal" : section === "pending-leave" ? "pending" : undefined} onOpenRecord={() => setCenterSection(section)} />;

  function openRequest(item: RequestTemplate) {
    if (remoteOnly && item.id !== "wfh") return;
    if (item.id === "wfh" && backendUser) connected.clearFeedback();
    setTemplate(item);
    setRequestDate(demoBusinessDate());
    setRequestDetail("");
    setRequestOption(item.id === "overtime" ? "2 giờ" : "Cả ngày");
    setCorrectionIn(""); setCorrectionOut("");
    setShiftStart(""); setShiftEnd("");
    setAmount("");
  }

  async function submitRequest() {
    if (remoteOnly || !template || template.id === "leave" || connectedTemplate) return;
    if (!me || me.status === "inactive") { toast.error("Persona này không có quan hệ lao động đang hoạt động để gửi yêu cầu."); return; }
    const selectedDay = new Date(`${requestDate}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(requestDate) || Number.isNaN(selectedDay.getTime()) || selectedDay.toISOString().slice(0, 10) !== requestDate || (template.id !== "adjustment" && requestDate < demoBusinessDate())) { toast.error("Chọn ngày hợp lệ; đơn mới không ở quá khứ (trừ điều chỉnh bản công). "); return; }
    const plan = template.id === "wfh" ? validateWfhPlan({ employee: me, employees, date: requestDate, today: demoBusinessDate(), requests, leaves: leaveStore.requests, periods, policies }) : null;
    if (plan && !plan.ok) { toast.error(plan.error); return; }
    const attendancePlan = template.id === "adjustment" || template.id === "overtime" ? validateAttendanceRequest({ type: template.type as "Điều chỉnh chấm công" | "Đăng ký OT", employee: me, date: requestDate, today: demoBusinessDate(), attendance, periods, requests, correctionIn, correctionOut, overtimeHours: Number.parseInt(requestOption, 10) }) : null;
    if (attendancePlan && !attendancePlan.ok) { toast.error(attendancePlan.error); return; }
    const assignment = shiftAssignments.find((item) => item.employeeId === me.id && item.date === requestDate);
    if (template.id === "swap") {
      const manager = employees.find((item) => item.id === me.managerId && item.status !== "inactive");
      if (!manager || !assignment) { toast.error("Cần có ca đã phân công và quản lý trực tiếp."); return; }
      if (!/^\d{2}:\d{2}$/.test(shiftStart) || !/^\d{2}:\d{2}$/.test(shiftEnd) || shiftStart >= shiftEnd || shiftStart === assignment.plannedIn && shiftEnd === assignment.plannedOut) { toast.error("Chọn giờ ca mới hợp lệ và khác ca hiện tại."); return; }
      if (requests.some((item) => item.type === "Đổi ca" && item.employeeId === me.id && item.date === requestDate && item.status !== "rejected") || leaveStore.requests.some((item) => item.employeeId === me.id && item.from <= requestDate && item.to >= requestDate && ["approved", "cancellation-pending"].includes(item.status)) || requests.some((item) => item.type === "WFH" && item.employeeId === me.id && item.date === requestDate && item.status === "approved")) { toast.error("Ngày này đã có yêu cầu đổi ca hoặc lịch nghỉ/WFH đã duyệt."); return; }
    }
    if (requestDetail.trim().length < 5) {
      toast.error("Vui lòng nhập nội dung yêu cầu rõ ràng hơn.");
      return;
    }
    if (template.id === "expense" && !amount.trim()) {
      toast.error("Vui lòng nhập số tiền đề nghị.");
      return;
    }

    const detail = template.id === "expense"
      ? `${requestDetail.trim()} · ${amount} ₫`
      : template.id === "adjustment" ? `${attendanceRow?.issue === "missing-in" ? "Thiếu check-in" : attendanceRow?.issue === "missing-out" ? "Thiếu check-out" : "Sai thời gian"} · ${requestDetail.trim()}`
      : template.id === "swap" ? `Ca ${shiftStart}–${shiftEnd} · ${requestDetail.trim()}`
      : `${requestOption} · ${requestDetail.trim()}`;
    const record = backendUser ? await connected.mutate("staff-requests", {
      key: clientCommandKey(), type: template.type, date: requestDate, detail,
      ...(template.id === "adjustment" ? { correctionIn: correctionIn || undefined, correctionOut: correctionOut || undefined } : {}),
      ...(template.id === "overtime" ? { overtimeHours: Number.parseInt(requestOption, 10) } : {}),
      ...(template.id === "swap" ? { shiftStart, shiftEnd } : {}),
    }, "Đã gửi vào luồng phê duyệt.") : null;
    if (backendUser && !record) return;
    const id = record?.id ?? addBusinessRequest({
      idPrefix: template.prefix,
      type: template.type,
      employeeId: me.id,
      employee: me.name,
      initials: me.initials,
      date: requestDate,
      detail,
      ...(plan?.ok ? { approverId: plan.approverId, approverName: employees.find((item) => item.id === plan.approverId)?.name, wfhPolicyVersion: plan.policyVersion } : {}),
      ...(attendancePlan?.ok ? { approverId: attendancePlan.managerId, approverName: employees.find((item) => item.id === attendancePlan.managerId)?.name, ...(template.id === "adjustment" ? { attendanceId: attendancePlan.row?.id, attendanceVersion: attendancePlan.row?.version ?? 1, correctionIn: correctionIn || undefined, correctionOut: correctionOut || undefined } : { overtimeHours: Number.parseInt(requestOption, 10) }) } : {}),
      ...(template.id === "swap" && assignment ? { approverId: me.managerId, approverName: employees.find((item) => item.id === me.managerId)?.name, shiftStart, shiftEnd, shiftAssignmentId: assignment.id } : {}),
    });
    setTemplate(null);
    setSelectedId(id);
    setFolder("sent");
    setView("center");
    toast.success(`${template.label} đã được gửi vào luồng phê duyệt.`);
  }

  async function submitDecision() {
    if (!selected || !decision) return;
    if (!canDecide(selected)) { toast.error("Chỉ quản lý trực tiếp được giao mới có thể xử lý đơn này."); return; }
    if (backendUser && selected.type === "WFH") {
      if (decision === "reject" && decisionNote.trim().length < 8) { toast.error("Cần nhập lý do từ chối ít nhất 8 ký tự."); return; }
      const approved = decision === "approve";
      const record = await connected.mutate(`requests/${selected.id}/decision`, { decision: approved ? "approved" : "rejected", note: decisionNote }, approved ? "Đã duyệt kế hoạch WFH." : "Đã từ chối đơn WFH.");
      if (!record) return;
      setFolder("done");
      setDecision(null);
      setDecisionNote("");
      return;
    }
    if (backendUser) {
      const record = await connected.mutate("staff-requests/decision", { id: selected.id, decision: decision === "approve" ? "approved" : "rejected", note: decisionNote }, "Đã lưu quyết định.");
      if (!record) return;
      setFolder("done");
      setDecision(null);
      setDecisionNote("");
      return;
    }
    if (selected.type === "Điều chỉnh chấm công" && decision === "approve" && (!selected.attendanceId || attendance.find((item) => item.id === selected.attendanceId && item.employeeId === selected.employeeId && item.resolution !== "approved" && item.resolution !== "rejected" && (item.version ?? 1) === selected.attendanceVersion) === undefined)) { toast.error("Bản công đã thay đổi; HR cần xem lại trước khi duyệt đơn cũ."); return; }
    if (selected.type === "Đổi ca" && decision === "approve" && (!selected.shiftAssignmentId || !shiftAssignments.some((item) => item.id === selected.shiftAssignmentId && item.employeeId === selected.employeeId && item.date === selected.date) || leaveStore.requests.some((item) => item.employeeId === selected.employeeId && item.from <= selected.date && item.to >= selected.date && ["approved", "cancellation-pending"].includes(item.status)) || requests.some((item) => item.type === "WFH" && item.employeeId === selected.employeeId && item.date === selected.date && item.status === "approved"))) { toast.error("Lịch phân ca đã thay đổi hoặc ngày này đã có nghỉ/WFH."); return; }
    if (decision !== "approve" && decisionNote.trim().length < 8) {
      toast.error("Cần nhập nội dung ít nhất 8 ký tự.");
      return;
    }
    if (!decideBusinessRequest(selected.id, decision === "approve" ? "approved" : "rejected", decisionNote, session.label, selfId)) { toast.error("Hồ sơ đã đổi trạng thái hoặc không thuộc tuyến duyệt của bạn."); return; }
    toast.success(decision === "approve" ? selected.type === "Điều chỉnh chấm công" ? "Đã xác nhận; chuyển HR đối soát bản công gốc." : "Đã phê duyệt yêu cầu. OT chưa tự cộng công hoặc phép bù." : "Đã từ chối yêu cầu.");
    setDecision(null);
    setDecisionNote("");
  }

  function openRecord(id: string) {
    const record = approvalRequests.find((item) => item.id === id);
    if (!record) return;
    setSelectedId(id);
    setFolder(folderFor(record, isOwn(record)));
    setCenterType("all");
    setCenterSection("general");
    setView("center");
  }

  return (
    <div className="page-stack approval-miniapp-workspace">
      <WorkspaceHeader title="Phê duyệt" />

      <nav className="segment-control approval-top-tabs approval-miniapp-tabs" aria-label="Điều hướng miniapp Phê duyệt">
        <MiniappTab active={view === "create"} icon={Send} label="Gửi yêu cầu" onClick={() => setView("create")} />
        <MiniappTab active={view === "center"} icon={Inbox} label="Trung tâm phê duyệt" count={pendingCount + pendingLeave} onClick={() => setView("center")} />
        <MiniappTab active={view === "analytics"} icon={BarChart3} label="Chẩn đoán hiệu quả" onClick={() => setView("analytics")} />
        <MiniappTab active={view === "data"} icon={Database} label="Quản lý dữ liệu" onClick={() => setView("data")} />
      </nav>

      {connected.notice && <p className="backend-alert" role="status">{connected.notice}</p>}
      {connected.error && !decision && !connectedTemplate && <p className="backend-alert error" role="alert">{connected.error}</p>}

      {view === "create" && (
        <RequestCatalog
          query={query}
          setQuery={setQuery}
          category={category}
          setCategory={setCategory}
          visibleTemplates={visibleTemplates}
          openRequest={openRequest}
          remoteOnly={remoteOnly}
        />
      )}
      {view === "center" && (
        <>
          <div className="approval-center-types" role="group" aria-label="Nhóm hồ sơ phê duyệt">
            <button className="secondary-button" aria-pressed={section === "general"} onClick={() => setCenterSection("general")}>Hồ sơ phê duyệt</button>
            {canApprove && <button className="secondary-button" aria-pressed={section === "pending-leave"} onClick={() => setCenterSection("pending-leave")}>Đơn nghỉ chờ duyệt ({pendingLeave})</button>}
            <button className="secondary-button" aria-pressed={section === "personal-leave"} onClick={() => { setLeaveRequestId(undefined); setCenterSection("personal-leave"); }}>Đơn nghỉ của tôi</button>
          </div>
          {section !== "general" ? (remoteOnly ? <fieldset className="mobile-module-preview" disabled aria-label="Xem đơn nghỉ">{leaveWorkspace}</fieldset> : leaveWorkspace) : (
            <>
              {initialRequestId && selectedId === initialRequestId && !selected && (
                <p className="backend-alert" role="status">{backendUser && !connected.state && !connected.error ? "Đang tải yêu cầu…" : "Không tìm thấy yêu cầu trong phạm vi của bạn."}</p>
              )}
              <ApprovalCenter
                requests={centerRequests}
                selectedId={selectedId}
                setSelectedId={setSelectedId}
                folder={currentFolder}
                setFolder={(next) => { setFolder(next); setSelectedId(""); }}
                isSelf={isOwn}
                canDecide={canDecide}
                type={centerType}
                loading={Boolean(backendUser && !connected.state && !connected.error)}
                setType={(next) => { setFolder(currentFolder); setCenterType(next); setSelectedId(""); }}
                requireSelection={Boolean(initialRequestId && selectedId === initialRequestId)}
                onDecision={(id, action) => { setSelectedId(id); setDecisionNote(""); connected.clearFeedback(); setDecision(action); }}
              />
            </>
          )}
        </>
      )}
      {view === "analytics" && <ApprovalAnalytics requests={approvalRequests} />}
      {view === "data" && <ApprovalDataManager requests={approvalRequests} onOpen={openRecord} />}

      {template?.id === "leave" && <LeaveRequestDialog onClose={() => setTemplate(null)} onSubmitted={(id) => {
        setTemplate(null);
        setLeaveRequestId(id);
        setCenterSection("personal-leave");
        setView("center");
      }} />}
      {connectedTemplate && <WfhRequestDialog businessDate={connected.state?.businessDate} initialDate={remoteOnly && connected.state ? nextWfhDate(connected.state) : undefined} busy={connected.busy} feedback={connected.error}
        blockedReason={canCreateConnectedWfh ? undefined : "Tài khoản này chưa được cấp quyền gửi đơn WFH."}
        onClose={() => { setTemplate(null); connected.clearFeedback(); }} onSubmit={async (input) => {
        const record = await connected.mutate("requests", input, "Đã gửi đơn đến quản lý trực tiếp.");
        if (!record) return;
        setTemplate(null);
        setSelectedId(record.id);
        setFolder("sent");
        setCenterType("WFH");
        setCenterSection("general");
        setView("center");
      }} />}
      <WorkflowDialog
        open={template !== null && template.id !== "leave" && !connectedTemplate}
        onOpenChange={(open) => !open && setTemplate(null)}
        title={template?.label ?? "Gửi yêu cầu"}
        description="Yêu cầu sẽ tự động đi đúng tuyến phê duyệt theo loại hồ sơ."
        footer={<><button className="secondary-button" onClick={() => setTemplate(null)}>Hủy</button><button className="primary-button" onClick={submitRequest}><Send size={15} strokeWidth={1.5} /> Gửi yêu cầu</button></>}
      >
        <div className="form-grid two-cols">
          <FormField label="Ngày áp dụng" required><input type="date" min={template?.id === "adjustment" ? undefined : demoBusinessDate()} value={requestDate} onChange={(event) => setRequestDate(event.target.value)} /></FormField>
          {template?.id === "expense" ? (
            <FormField label="Số tiền đề nghị" required><input inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="4.850.000" /></FormField>
          ) : (
            <FormField label={template?.id === "adjustment" ? "Loại điều chỉnh" : template?.id === "swap" ? "Ca hiện tại" : template?.id === "overtime" ? "Thời lượng OT" : "Thời lượng"} required>
              {template?.id === "adjustment" ? <input readOnly value={attendanceRow ? attendanceRow.issue === "missing-in" ? "Thiếu check-in" : attendanceRow.issue === "missing-out" ? "Thiếu check-out" : "Sai thời gian" : "Chọn ngày có ngoại lệ"} /> : template?.id === "swap" ? <input readOnly value={assignedShift ? `${assignedShift.plannedIn}–${assignedShift.plannedOut}` : "Chưa phân ca"} /> : <select value={requestOption} onChange={(event) => setRequestOption(event.target.value)}>{template?.id === "overtime" ? <><option>1 giờ</option><option>2 giờ</option><option>3 giờ</option><option>4 giờ</option></> : <option>Cả ngày</option>}</select>}
            </FormField>
          )}
        </div>
        {template?.id === "wfh" && <p className="muted">Quỹ tháng {requestDate.slice(0, 7)}: {usedQuota}/{quota?.days ?? "—"} ngày đã dùng hoặc đang chờ · mỗi đơn một ngày · chính sách v{quota?.version ?? "—"}.</p>}
        {template?.id === "adjustment" && <><p className="muted">{attendanceRow ? `${attendanceRow.id} · gốc ${attendanceRow.events.find((item) => item.kind === "check-in")?.at ?? "—"}–${attendanceRow.events.find((item) => item.kind === "check-out")?.at ?? "—"} · ${attendanceRow.issue}` : "Chọn ngày có bản ghi công bất thường của bạn trong kỳ đang đối soát."} Bản gốc không bị sửa.</p><div className="form-grid two-cols"><FormField label="Giờ vào đề nghị"><input type="time" value={correctionIn} onChange={(event) => setCorrectionIn(event.target.value)} /></FormField><FormField label="Giờ ra đề nghị"><input type="time" value={correctionOut} onChange={(event) => setCorrectionOut(event.target.value)} /></FormField></div></>}
        {template?.id === "swap" && <div className="form-grid two-cols"><FormField label="Giờ bắt đầu mới" required><input type="time" value={shiftStart} onChange={(event) => setShiftStart(event.target.value)} /></FormField><FormField label="Giờ kết thúc mới" required><input type="time" value={shiftEnd} onChange={(event) => setShiftEnd(event.target.value)} /></FormField></div>}
        {template?.id === "overtime" && <p className="muted">OT được duyệt chỉ là kế hoạch 1–4 giờ. Chưa tự tính bảng công, phép bù hoặc lương.</p>}
        <div className="dialog-field-gap">
          <FormField label={template?.id === "expense" ? "Mục đích chi" : template?.id === "wfh" ? "Kế hoạch công việc" : template?.id === "overtime" ? "Công việc dự kiến" : "Nội dung / lý do"} required>
            <textarea value={requestDetail} onChange={(event) => setRequestDetail(event.target.value)} placeholder="Mô tả đủ thông tin để người duyệt ra quyết định..." />
          </FormField>
        </div>
      </WorkflowDialog>

      {selected && (
        <WorkflowDialog
          open={decision !== null}
          onOpenChange={(open) => { if (!open && !connected.busy) { setDecision(null); connected.clearFeedback(); } }}
          title={decision === "approve" ? "Xác nhận phê duyệt" : "Từ chối yêu cầu"}
          description={`${selected.id} · ${selected.employee}`}
          footer={<><button className="secondary-button" disabled={connected.busy} onClick={() => { setDecision(null); connected.clearFeedback(); }}>Hủy</button><button className={decision === "approve" ? "primary-button" : "secondary-button reject"} disabled={connected.busy} onClick={submitDecision}>{decision === "approve" ? "Phê duyệt" : "Gửi lý do từ chối"}</button></>}
        >
          {selected.type === "WFH" && connected.error && <p className="backend-alert error" role="alert">{connected.error}</p>}
          <FormField label={decision === "approve" ? "Ghi chú (không bắt buộc)" : "Nội dung"} required={decision !== "approve"}>
            <textarea value={decisionNote} maxLength={selected.type === "WFH" && backendUser ? 2000 : undefined} onChange={(event) => setDecisionNote(event.target.value)} placeholder="Thêm ngữ cảnh rõ ràng cho nhân viên..." />
          </FormField>
        </WorkflowDialog>
      )}
    </div>
  );
}

function MiniappTab({ active, icon: Icon, label, count, onClick }: { active: boolean; icon: LucideIcon; label: string; count?: number; onClick: () => void }) {
  return <button className={active ? "is-active" : ""} aria-current={active ? "page" : undefined} onClick={onClick}><Icon size={16} strokeWidth={1.6} /><span>{label}</span>{count !== undefined && <b>{count}</b>}</button>;
}

function RequestCatalog({ query, setQuery, category, setCategory, visibleTemplates, openRequest, remoteOnly }: { query: string; setQuery: (value: string) => void; category: RequestCategory; setCategory: (value: RequestCategory) => void; visibleTemplates: RequestTemplate[]; openRequest: (item: RequestTemplate) => void; remoteOnly: boolean }) {
  return (
    <section className="request-catalog">
      <div className="approval-search"><Search size={17} strokeWidth={1.5} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm loại yêu cầu..." aria-label="Tìm loại yêu cầu" /></div>
      <div className="request-library">
        <aside className="segment-control" aria-label="Nh??m y??u c???u">
          {[{ id: "all", label: "Tất cả" }, { id: "attendance", label: "Điểm danh & OT" }, { id: "timeoff", label: "WFH & nghỉ phép" }].map((item) => <button className={category === item.id ? "is-active" : ""} key={item.id} onClick={() => setCategory(item.id as RequestCategory)}>{item.label}</button>)}
        </aside>
        <div className="request-library-content">
          <header><div><h2>{category === "all" ? "Tất cả yêu cầu" : category === "attendance" ? "Điểm danh & OT" : category === "finance" ? "Tài chính" : "WFH & nghỉ phép"}</h2></div><span>{visibleTemplates.length} biểu mẫu</span></header>
          <div className="request-tile-grid">{visibleTemplates.length ? visibleTemplates.map((item) => <RequestTile key={item.id} item={item} disabled={remoteOnly && item.id !== "wfh"} onClick={() => openRequest(item)} />) : <div className="request-empty compact-empty"><SemanticIcon icon={FileQuestion} tone="blue" /><strong>Không có biểu mẫu phù hợp</strong></div>}</div>
        </div>
      </div>
    </section>
  );
}

function RequestTile({ item, onClick, disabled }: { item: RequestTemplate; onClick: () => void; disabled: boolean }) {
  return <button className="request-tile" disabled={disabled} onClick={onClick}><SemanticIcon icon={item.icon} tone={item.tone} /><div><strong>{item.label}</strong><small>{item.description}</small></div><ChevronRight size={16} strokeWidth={1.5} /></button>;
}

function folderFor(item: BusinessRequest, isOwn: boolean): CenterFolder {
  if (isOwn) return "sent";
  if (item.status === "pending") return "todo";
  return item.status === "hr-review" ? "cc" : "done";
}

function ApprovalCenter({ requests, selectedId, setSelectedId, folder, setFolder, isSelf, canDecide, type, setType, loading, requireSelection, onDecision }: {
  requests: BusinessRequest[];
  selectedId: string;
  setSelectedId: (id: string) => void;
  folder: CenterFolder;
  setFolder: (folder: CenterFolder) => void;
  isSelf: (item: BusinessRequest) => boolean;
  canDecide: (item: BusinessRequest) => boolean;
  type: BusinessRequestType | "all";
  setType: (type: BusinessRequestType | "all") => void;
  loading: boolean;
  requireSelection: boolean;
  onDecision: (id: string, value: "approve" | "reject") => void;
}) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const needsAction = (item: BusinessRequest) => item.status === "pending" && canDecide(item);
  const folders = [
    { id: "todo" as const, label: "Chờ tôi duyệt", icon: Inbox, count: requests.filter(needsAction).length },
    { id: "done" as const, label: "Đã xử lý", icon: CheckCircle2, count: requests.filter((item) => !isSelf(item) && (item.status === "approved" || item.status === "rejected")).length },
    { id: "cc" as const, label: "Đã CC", icon: ListChecks, count: requests.filter((item) => item.status === "hr-review").length },
    { id: "sent" as const, label: "Đã gửi", icon: Send, count: requests.filter(isSelf).length },
  ];
  const folderRequests = requests.filter((item) => {
    if (folder === "todo") return needsAction(item);
    if (folder === "done") return !isSelf(item) && (item.status === "approved" || item.status === "rejected");
    if (folder === "cc") return item.status === "hr-review";
    return isSelf(item);
  }).filter((item) => (!status || item.status === status) && `${item.id} ${item.employee} ${item.detail}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));
  const selected = folderRequests.find((item) => item.id === selectedId) ?? (requireSelection ? undefined : folderRequests[0]);

  const filtersActive = Boolean(query.trim() || type !== "all" || status);
  function clearFilters() {
    setQuery("");
    setStatus("");
    if (type !== "all") setType("all");
  }
  return (
    <section className={`approval-center-shell panel${folderRequests.length ? "" : " is-empty"}`}>
      <div className="approval-center-filters" role="group" aria-label="Bộ lọc hồ sơ phê duyệt">
        <label className="approval-center-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm mã, người gửi hoặc nội dung" aria-label="Tìm hồ sơ phê duyệt" /></label>
        <select aria-label="Loại yêu cầu" value={type} onChange={(event) => setType(event.target.value as BusinessRequestType | "all")}>
          <option value="all">Mọi loại yêu cầu</option>
          {activeTemplates.filter((item) => item.id !== "leave").map((item) => <option key={item.id} value={item.type}>{item.label}</option>)}
          <option value="Nghỉ việc">Đơn nghỉ việc</option>
        </select>
        <select aria-label="Trạng thái hồ sơ" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Mọi trạng thái</option>
          {(["pending", "approved", "rejected", "hr-review"] as const).map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}
        </select>
        {filtersActive && folderRequests.length > 0 && <button className="secondary-button approval-clear-filters" onClick={clearFilters}>Xóa bộ lọc</button>}
      </div>
      <aside className="approval-folder-nav">
        {folders.map((item) => {
          const Icon = item.icon;
          return <button key={item.id} className={folder === item.id ? "is-active" : ""} aria-pressed={folder === item.id} onClick={() => { setFolder(item.id); setStatus(""); }}><Icon size={17} strokeWidth={1.5} /><span>{item.label}</span><b>{item.count}</b></button>;
        })}
      </aside>

      <div className="approval-record-list">
        <header><strong>{folders.find((item) => item.id === folder)?.label}</strong><span>{folderRequests.length} hồ sơ</span></header>
        <div>
          {folderRequests.map((request) => <ApprovalRecordCard key={request.id} request={request} active={selected?.id === request.id} onClick={() => setSelectedId(request.id)} />)}
          {folderRequests.length === 0 && <div className="approval-empty">{loading ? <strong role="status">Đang tải hồ sơ…</strong> : <><SemanticIcon icon={CheckCircle2} tone="emerald" /><strong>{filtersActive ? "Không tìm thấy hồ sơ phù hợp" : folder === "todo" ? "Bạn chưa có yêu cầu cần duyệt" : "Chưa có hồ sơ trong mục này"}</strong>{filtersActive && <button className="secondary-button approval-clear-filters" onClick={clearFilters}>Xóa bộ lọc</button>}</>}</div>}
        </div>
      </div>

      {selected ? (
        <ApprovalRecordDetail request={selected} canApprove={canDecide(selected)} setDecision={(value) => onDecision(selected.id, value)} />
      ) : folderRequests.length > 0 ? (
        <div className="approval-empty approval-empty-detail"><SemanticIcon icon={FileQuestion} tone="blue" /><strong>Chọn một hồ sơ</strong><span>Chi tiết và luồng phê duyệt sẽ hiển thị tại đây.</span></div>
      ) : null}
    </section>
  );
}

function ApprovalRecordCard({ request, active, onClick }: { request: BusinessRequest; active: boolean; onClick: () => void }) {
  return (
    <button className={`approval-record-card${active ? " is-active" : ""}`} onClick={onClick}>
      <div><strong>{displayType(request.type)}</strong><RequestStatus status={request.status} type={request.type} /></div>
      <p>{request.detail}</p>
      <footer><span className="avatar avatar-sm">{request.initials}</span><span>{request.employee}</span><time>{submittedLabel(request)}</time></footer>
    </button>
  );
}

function ApprovalRecordDetail({ request, canApprove, setDecision }: { request: BusinessRequest; canApprove: boolean; setDecision: (value: "approve" | "reject") => void }) {
  return (
    <article className="approval-record-detail">
      <header>
        <div><span>{request.id}</span><h2>{displayType(request.type)}</h2></div>
        <RequestStatus status={request.status} type={request.type} />
      </header>
      <div className="approval-requester"><span className="avatar">{request.initials}</span><div><strong>{request.employee}</strong><span>{request.employeeId ?? "Fixture cũ"} · gửi {submittedLabel(request)}</span></div></div>
      <div className="segment-control approval-detail-tabs"><span>Chi tiết và tuyến duyệt</span></div>
      <section className="approval-detail-section">
        <h3>Chi tiết yêu cầu</h3>
        <dl>
          <div><dt>Ngày áp dụng</dt><dd>{request.date}</dd></div>
          <div><dt>Loại yêu cầu</dt><dd>{displayType(request.type)}</dd></div>
          <div><dt>Nội dung</dt><dd>{request.detail}</dd></div>
        </dl>
      </section>
      <RequestContext type={request.type} />
      <ApprovalProcess request={request} />
      {request.note && <div className="decision-note"><strong>Ghi chú quyết định</strong><p>{request.note}</p></div>}
      {canApprove && request.status === "pending" && (
        <footer className="approval-actions approval-detail-actions">
          <button className="secondary-button reject" onClick={() => setDecision("reject")}><X size={15} strokeWidth={1.5} /> Từ chối</button>
          <button className="primary-button" onClick={() => setDecision("approve")}><Check size={15} strokeWidth={1.5} /> Phê duyệt</button>
        </footer>
      )}
    </article>
  );
}

function ApprovalProcess({ request }: { request: BusinessRequest }) {
  const finalLabel = "Quản lý trực tiếp xác nhận";
  return (
    <section className="approval-process">
      <h3>Hồ sơ phê duyệt</h3>
      <div className="approval-process-step is-complete"><i><Check size={12} /></i><div><strong>Gửi yêu cầu</strong><span>{request.employee} · {submittedLabel(request)}</span></div><small>Đã gửi</small></div>
      {request.approverId && <div className={`approval-process-step${request.status === "pending" ? " is-current" : request.status === "approved" || request.status === "hr-review" ? " is-complete" : " is-rejected"}`}><i>{request.status === "approved" || request.status === "hr-review" ? <Check size={12} /> : <Clock3 size={12} />}</i><div><strong>{finalLabel}</strong><span>{request.approverName ?? "Chưa xác định người duyệt"}</span></div><small>{request.status === "hr-review" ? "Đã xác nhận" : statusLabel(request.status)}</small></div>}
      {request.type === "Nghỉ việc" && <div className={`approval-process-step${request.status === "hr-review" ? " is-current" : request.status === "approved" ? " is-complete" : ""}`}><i>{request.status === "approved" ? <Check size={12} /> : <Clock3 size={12} />}</i><div><strong>HR khởi tạo bàn giao</strong><span>Đơn đã xác nhận được chuyển đến danh sách Offboarding.</span></div><small>{request.status === "hr-review" ? "Chờ HR" : request.status === "approved" ? "Đã mở" : "Chưa đến bước"}</small></div>}
      {request.type === "Điều chỉnh chấm công" && <div className={`approval-process-step${request.status === "hr-review" ? " is-current" : request.status === "approved" ? " is-complete" : ""}`}><i><Clock3 size={12} /></i><div><strong>HR đối soát bản công</strong><span>{request.attendanceId ?? "Chưa gắn bản công"} · không sửa sự kiện gốc</span></div><small>{request.status === "hr-review" ? "Đang chờ HR" : request.status === "approved" ? "Đã áp dụng" : "Chưa đến bước"}</small></div>}
    </section>
  );
}

function ApprovalAnalytics({ requests }: { requests: BusinessRequest[] }) {
  const pending = requests.filter((item) => item.status === "pending").length;
  const completed = requests.filter((item) => item.status === "approved" || item.status === "rejected").length;
  const approved = requests.filter((item) => item.status === "approved").length;
  const completionRate = requests.length ? Math.round((completed / requests.length) * 100) : 0;
  const approvalRate = completed ? Math.round((approved / completed) * 100) : 0;

  return (
    <section className="approval-analytics">
      <div className="approval-metric-grid">
        <MetricCard label="Tổng hồ sơ" value={String(requests.length)} note="Cùng một nguồn dữ liệu" />
        <MetricCard label="Đang chờ" value={String(pending)} note="Cần tiếp tục xử lý" tone="warning" />
        <MetricCard label="Đã hoàn tất" value={`${completionRate}%`} note={`${completed}/${requests.length} hồ sơ`} tone="success" />
        <MetricCard label="Tỷ lệ phê duyệt" value={`${approvalRate}%`} note="Trên hồ sơ đã xử lý" tone="blue" />
      </div>
      <div className="approval-diagnostics-grid">
        <article className="panel workflow-health-panel">
          <header><div><h2>Sức khỏe từng luồng</h2><p>Số liệu đọc trực tiếp từ kho yêu cầu dùng chung.</p></div><BarChart3 size={20} strokeWidth={1.5} /></header>
          <div className="workflow-health-list">{activeTemplates.filter((item) => item.id !== "leave").map((template) => {
            const records = requests.filter((item) => item.type === template.type);
            const done = records.filter((item) => item.status !== "pending").length;
            const rate = records.length ? Math.round((done / records.length) * 100) : 0;
            return <div key={template.id}><SemanticIcon icon={template.icon} tone={template.tone} size={17} /><div><strong>{template.label}</strong><small>{records.length} hồ sơ · {records.length - done} đang chờ</small><i><b style={{ width: `${rate}%` }} /></i></div><em>{rate}%</em></div>;
          })}</div>
        </article>
        <aside className="panel approval-bottleneck-panel">
          <ListChecks size={22} strokeWidth={1.5} />
          <h2>Điểm cần chú ý</h2>
          <strong>{pending > 0 ? `${pending} hồ sơ đang chờ xử lý` : "Không có hồ sơ tồn"}</strong>
          <p>{pending > 0 ? "Ưu tiên đơn có ngày áp dụng gần nhất; điều chỉnh công còn bước HR." : "Không có đơn đang chờ quản lý trong phạm vi."}</p>
          <div><span>Nguồn dữ liệu</span><b>Approval workspace</b></div>
          <div><span>Luồng đang theo dõi</span><b>{activeTemplates.length - 1}</b></div>
        </aside>
      </div>
    </section>
  );
}

function MetricCard({ label, value, note, tone = "" }: { label: string; value: string; note: string; tone?: string }) {
  return <article className={`panel approval-metric-card ${tone}`}><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

function ApprovalDataManager({ requests, onOpen }: { requests: BusinessRequest[]; onOpen: (id: string) => void }) {
  const [type, setType] = useState<"all" | BusinessRequestType>("all");
  const [status, setStatus] = useState<"all" | BusinessRequestStatus>("all");
  const [query, setQuery] = useState("");
  const visible = requests.filter((item) => (
    (type === "all" || item.type === type)
    && (status === "all" || item.status === status)
    && `${item.id} ${item.employee} ${item.detail}`.toLowerCase().includes(query.toLowerCase())
  ));

  return (
    <section className="approval-data-shell panel">
      <aside className="approval-data-sidebar">
        <header><Database size={18} strokeWidth={1.5} /><strong>Bảng chi tiết</strong></header>
        <button className={type === "all" ? "is-active" : ""} onClick={() => setType("all")}><span>Tất cả luồng</span><b>{requests.length}</b></button>
        {activeTemplates.filter((item) => item.id !== "leave").map((template) => <button key={template.id} className={type === template.type ? "is-active" : ""} onClick={() => setType(template.type)}><span>{template.shortLabel}</span><b>{requests.filter((item) => item.type === template.type).length}</b></button>)}
      </aside>
      <div className="approval-data-content">
        <header className="approval-data-toolbar">
          <div><h2>{type === "all" ? "Tất cả dữ liệu phê duyệt" : displayType(type)}</h2><span>{visible.length} bản ghi</span></div>
          <div><label><Search size={15} strokeWidth={1.5} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm mã, người gửi..." /></label><select value={status} onChange={(event) => setStatus(event.target.value as "all" | BusinessRequestStatus)}><option value="all">Tất cả trạng thái</option><option value="pending">Chờ phê duyệt</option><option value="approved">Đã duyệt</option><option value="rejected">Từ chối</option><option value="hr-review">Chờ HR đối soát</option></select></div>
        </header>
        <div className="approval-data-table-wrap">
          <table className="approval-data-table">
            <thead><tr><th>Request No.</th><th>Trạng thái</th><th>Quy trình</th><th>Người gửi</th><th>Ngày áp dụng</th><th>Gửi lúc</th></tr></thead>
            <tbody>{visible.map((request) => <tr key={request.id} onClick={() => onOpen(request.id)}><td><button>{request.id}</button></td><td><RequestStatus status={request.status} type={request.type} /></td><td>{displayType(request.type)}</td><td><span className="approval-table-person"><i className="avatar avatar-sm">{request.initials}</i>{request.employee}</span></td><td>{request.date}</td><td>{submittedLabel(request)}</td></tr>)}</tbody>
          </table>
          {visible.length === 0 && <div className="approval-empty"><SemanticIcon icon={Database} tone="violet" /><strong>Không có bản ghi</strong><span>Hãy đổi bộ lọc để xem dữ liệu khác.</span></div>}
        </div>
      </div>
    </section>
  );
}

function RequestStatus({ status, type }: { status: BusinessRequestStatus; type?: BusinessRequestType }) {
  return <StatusPill tone={status === "pending" ? "warning" : status === "approved" ? "success" : status === "rejected" ? "danger" : "blue"}>{type === "Nghỉ việc" && status === "hr-review" ? "Chờ HR" : type === "Nghỉ việc" && status === "approved" ? "Đã mở bàn giao" : statusLabel(status)}</StatusPill>;
}

function statusLabel(status: BusinessRequestStatus) {
  if (status === "pending") return "Chờ phê duyệt";
  if (status === "approved") return "Đã phê duyệt";
  if (status === "rejected") return "Đã từ chối";
  return "Chờ HR đối soát";
}

function displayType(type: BusinessRequestType) {
  if (type === "WFH") return "Đơn WFH";
  if (type === "Chi phí") return "Đề nghị chi tiền";
  if (type === "Điều chỉnh chấm công") return "Điều chỉnh Clock-in/out";
  if (type === "Đăng ký OT") return "Đăng ký OT";
  return type;
}

function RequestContext({ type }: { type: BusinessRequestType }) {
  const data = type === "Nghỉ việc"
    ? { icon: FileQuestion, title: "Đơn xin nghỉ việc", copy: "Quản lý xác nhận đề xuất; HR mới khởi tạo quy trình bàn giao. Đơn chưa thay đổi trạng thái nhân sự hay tài khoản." }
    : type === "Nghỉ phép"
    ? { icon: CalendarDays, title: "Ngữ cảnh nghỉ phép", copy: "Còn 12 ngày phép · không trùng lịch nghỉ trong nhóm." }
    : type === "WFH"
      ? { icon: Laptop2, title: "Chính sách WFH", copy: "Daily Report được gắn với ngày làm việc từ xa sau khi đơn được duyệt." }
      : type === "Chi phí"
        ? { icon: ReceiptText, title: "Ngữ cảnh kinh phí", copy: "Yêu cầu đi qua quản lý trực tiếp trước bước kiểm tra hạn mức." }
        : type === "Đăng ký OT"
          ? { icon: Clock3, title: "Kế hoạch làm thêm", copy: "Quản lý xác nhận đề nghị OT; demo chưa tự cộng giờ công, phép bù hoặc tiền lương." }
          : { icon: FileClock, title: "Đối chiếu điểm danh", copy: "Yêu cầu gắn với bản công demo; quản lý xác nhận và HR ghi adjustment riêng, sự kiện gốc không đổi." };
  const Icon = data.icon;
  return <div className="team-context"><div><Icon size={16} strokeWidth={1.5} /><strong>{data.title}</strong></div><p>{data.copy}</p></div>;
}
