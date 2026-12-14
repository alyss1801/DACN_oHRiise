"use client";

import { useId, useState } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { useDemoData } from "@/features/demo/demo-data-context";
import { FormField, WorkflowDialog } from "@/features/employee/workspace-frame";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { useSession } from "@/features/session/session-context";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { demoBusinessDate } from "@/lib/demo-clock";
import { useLeaveDemo } from "./leave-demo-context";
import { effectiveLeaveEntitlement, leaveBalance, leaveDays, type LeavePortion, type LeaveType } from "./leave-model";

export function LeaveRequestDialog({ onClose, onSubmitted }: { onClose: () => void; onSubmitted: (id: string) => void }) {
  const { session, backendUser } = useSession();
  const { employees, leaveAdjustments, policies } = useHrDemo();
  const { store, submit } = useLeaveDemo();
  const { requests } = useDemoData();
  const formId = useId();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [portion, setPortion] = useState<LeavePortion>("full");
  const [type, setType] = useState<LeaveType>("annual");
  const [reason, setReason] = useState("");
  const [handover, setHandover] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const selfId = session.employeeId ?? personaEmployeeIds[session.id];
  const me = employees.find((item) => item.id === selfId);
  const manager = employees.find((item) => item.id === me?.managerId);
  const adjustment = selfId ? leaveAdjustments[selfId] ?? 0 : 0;
  const reviewer = employees.find((item) => item.id === "OH-0091");
  const policy = effectiveLeaveEntitlement(policies, from);
  const balance = selfId && policy ? leaveBalance(store, selfId, adjustment, policy.days, from.slice(0, 4)) : null;
  const days = leaveDays(from, to, portion);
  const canSubmit = Boolean(me?.managerId && me.status !== "inactive" && days && policy &&
    (type !== "annual" || !balance || days <= balance.available));

  async function submitRequest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !selfId || !me?.managerId || busy) return;
    if (requests.some((item) => item.type === "WFH" && (item.employeeId === selfId || item.employee === me.name) &&
      item.status !== "rejected" && item.date >= from && item.date <= (to || from))) {
      setError("Khoảng ngày này đã có đơn WFH đang hiệu lực hoặc chờ duyệt.");
      return;
    }
    setBusy(true);
    const result = await submit({ employeeId: selfId, managerId: me.managerId, hrReviewerId: "OH-0091", type, from, to: to || from, portion, reason, handover, adjustment });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success("Đã gửi đơn đến người duyệt.");
    onSubmitted(result.request.id);
  }

  const today = demoBusinessDate();
  const dateFormat = (date: string) => date.split("-").reverse().join("/");
  const currentPolicy = effectiveLeaveEntitlement(policies, today);
  const currentBalance = selfId && currentPolicy ? leaveBalance(store, selfId, adjustment, currentPolicy.days, today.slice(0, 4)) : null;
  return (
    <WorkflowDialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }} title="Tạo đơn nghỉ"
      description={currentBalance ? `Phép năm khả dụng: ${currentBalance.available} ngày` : "Gửi đơn nghỉ đến quản lý trực tiếp."}
      footer={<><button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Hủy</button><button type="submit" form={formId} className="primary-button" disabled={!canSubmit || busy}><Send size={15} /> Gửi đơn</button></>}>
      <form id={formId} className="request-detail-form" onChange={() => setError("")} onSubmit={submitRequest}>
        {error && <p className="backend-alert error" role="alert">{error}</p>}
        {!me?.managerId && <p className="backend-alert" role="status">Hồ sơ cần có quản lý trực tiếp để gửi đơn nghỉ.</p>}
        {me?.status === "inactive" && <p className="backend-alert" role="status">Nhân sự đã nghỉ không thể gửi đơn mới.</p>}
        <div className="form-grid two-cols">
          <FormField label="Loại nghỉ"><select value={type} onChange={(event) => setType(event.target.value as LeaveType)}><option value="annual">Phép năm</option><option value="unpaid">Không lương</option></select></FormField>
          <FormField label="Thời lượng"><select value={portion} onChange={(event) => { const next = event.target.value as LeavePortion; setPortion(next); if (next !== "full") setTo(from); }}><option value="full">Cả ngày</option><option value="morning">Buổi sáng</option><option value="afternoon">Buổi chiều</option></select></FormField>
          <FormField label="Từ ngày" hint={from ? dateFormat(from) : "Chọn ngày bằng lịch của trình duyệt"} required><input type="date" min={today} required value={from} onChange={(event) => { const next = event.target.value; setFrom(next); if (portion !== "full" || !to || to < next) setTo(next); }} /></FormField>
          <FormField label="Đến ngày"><input type="date" min={from} value={to} onChange={(event) => setTo(event.target.value)} disabled={portion !== "full"} /></FormField>
          <FormField label="Người bàn giao" required><input required value={handover} onChange={(event) => setHandover(event.target.value)} placeholder="Tên người nhận việc" /></FormField>
        </div>
        {manager && <div className="leave-review-route"><strong>Tuyến duyệt</strong><span>{manager.name}{backendUser && manager.id === reviewer?.id ? " (Quản lý trực tiếp và HR)" : reviewer ? ` → ${reviewer.name} (HR)` : ""}</span></div>}
        <FormField label="Lý do nghỉ" hint="Ít nhất 8 ký tự" required><textarea required minLength={8} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} /></FormField>
        <div className="muted" aria-live="polite">
          {from && days === 0 ? "Khoảng ngày đã chọn cần có ít nhất một ngày làm việc." :
            from && !policy ? "Ngày bắt đầu chưa có chính sách phép áp dụng." :
            days > 0 && policy ? `${days} ngày làm việc${type === "unpaid" ? " · không trừ phép năm" : balance ? days > balance.available ? " · Số ngày phép khả dụng không đủ" : ` · dự kiến còn ${balance.available - days} ngày phép` : ""}` : null}
        </div>
      </form>
    </WorkflowDialog>
  );
}
