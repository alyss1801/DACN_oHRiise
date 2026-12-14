import { z } from "zod";
import { validateAttendanceRequest } from "../../features/hr/attendance-request-model";
import type { BusinessRequest } from "../../features/demo/demo-data-context";
import { operationsFor } from "./operations";
import { actor, allowedCodes, audit, businessDate, DemoError, inScope, requireCode } from "./service";
import { transaction } from "./repository";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const staffRequestSchema = z.object({
  key: z.string().uuid(),
  type: z.enum(["Điều chỉnh chấm công", "Đăng ký OT", "Đổi ca", "Nghỉ việc"]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  detail: z.string().trim().min(8).max(2000),
  correctionIn: time.optional(), correctionOut: time.optional(), overtimeHours: z.number().int().min(1).max(4).optional(),
  shiftStart: time.optional(), shiftEnd: time.optional(),
}).strict();

export const staffDecisionSchema = z.object({
  id: z.string().min(1).max(120), decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(2000).default(""),
}).strict();

function hasLeave(employeeId: string, date: string, leaves: ReturnType<typeof operationsFor>["leave"]["requests"]) {
  return leaves.some(item => item.employeeId === employeeId && item.from <= date && item.to >= date && ["approved", "cancellation-pending"].includes(item.status));
}

export async function createStaffRequest(token: string, input: z.infer<typeof staffRequestSchema>) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "leave.self.request");
    const { hr, leave } = operationsFor(state);
    const employee = hr.employees.find(item => item.id === user.employeeId && item.status !== "inactive");
    if (!employee) throw new DemoError(422, "Tài khoản không có hồ sơ đang làm việc.");
    const { date, type, detail, correctionIn, correctionOut, overtimeHours, shiftStart, shiftEnd } = input;
    const id = `REQ-${user.employeeId}-${input.key}`;
    const replay = state.requests.find(item => item.id === id);
    if (replay) {
      if (replay.type !== type || replay.date !== date || replay.detail !== detail || replay.correctionIn !== correctionIn || replay.correctionOut !== correctionOut || replay.overtimeHours !== overtimeHours || replay.shiftStart !== shiftStart || replay.shiftEnd !== shiftEnd) throw new DemoError(409, "Lần gửi trước có nội dung khác.");
      return replay;
    }
    const stamp = new Date(`${date}T00:00:00Z`);
    const today = businessDate();
    if (!Number.isFinite(stamp.getTime()) || stamp.toISOString().slice(0, 10) !== date || (type !== "Điều chỉnh chấm công" && date < today)) throw new DemoError(422, "Ngày áp dụng không hợp lệ.");
    if (state.requests.some(item => item.employeeId === employee.id && item.type === type && (item.date === date || type === "Nghỉ việc") && item.status !== "rejected"
      && !(type === "Nghỉ việc" && hr.cases.some(entry => entry.kind === "offboarding" && entry.sourceReference === item.id && entry.cancelledAt)))) throw new DemoError(409, "Đã có yêu cầu cùng loại còn hiệu lực.");
    const reviewer = state.users.find(item => item.employeeId === employee.managerId && item.id !== user.id && item.account.status === "active" && allowedCodes(state, item).includes("leave.approve") && inScope(item, employee.id, hr.employees));
    if (!reviewer && type !== "Nghỉ việc") throw new DemoError(422, "Quản lý trực tiếp chưa có tài khoản duyệt trong phạm vi.");
    const submittedAt = new Date().toISOString();
    const request: BusinessRequest = { id, type, employeeId: employee.id, employee: employee.name, initials: employee.initials,
      date, detail, submitted: new Date(submittedAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), submittedAt,
      status: reviewer ? "pending" : "hr-review", approverId: reviewer?.employeeId, approverName: reviewer?.name };
    if (type === "Điều chỉnh chấm công" || type === "Đăng ký OT") {
      const plan = validateAttendanceRequest({ type, employee, date, today, requests: state.requests, attendance: hr.attendance, periods: hr.periods, correctionIn, correctionOut, overtimeHours });
      if (!plan.ok) throw new DemoError(422, plan.error);
      if (type === "Đăng ký OT") request.overtimeHours = overtimeHours;
      else Object.assign(request, { attendanceId: plan.row!.id, attendanceVersion: plan.row!.version ?? 1, correctionIn, correctionOut });
    } else if (type === "Đổi ca") {
      const assignment = hr.shiftAssignments.find(item => item.employeeId === employee.id && item.date === date);
      if (!assignment || !shiftStart || !shiftEnd || shiftStart >= shiftEnd || hasLeave(employee.id, date, leave.requests)
        || state.requests.some(item => item.employeeId === employee.id && item.type === "WFH" && item.date === date && item.status === "approved")) throw new DemoError(422, "Ca hoặc thời gian đổi ca không hợp lệ, hoặc trùng nghỉ/WFH.");
      if (hr.periods.find(item => item.id === date.slice(0, 7))?.status !== "reconciling") throw new DemoError(409, "Kỳ công chưa mở hoặc đã chốt.");
      Object.assign(request, { shiftAssignmentId: assignment.id, shiftStart, shiftEnd });
    }
    state.requests.unshift(request);
    audit(state, user, "SUBMIT_STAFF_REQUEST", id, type);
    return request;
  });
}

export async function decideStaffRequest(token: string, input: z.infer<typeof staffDecisionSchema>) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "leave.approve");
    const { hr, leave } = operationsFor(state);
    const request = state.requests.find(item => item.id === input.id && item.type !== "WFH");
    if (!request?.employeeId || request.approverId !== user.employeeId || request.employeeId === user.employeeId || !inScope(user, request.employeeId, hr.employees)) throw new DemoError(403, "Đơn không thuộc tuyến duyệt.");
    if (request.status !== "pending") throw new DemoError(409, "Đơn đã đổi trạng thái.");
    if (input.decision === "rejected" && input.note.length < 8) throw new DemoError(422, "Cần lý do từ chối ít nhất 8 ký tự.");
    if (input.decision === "approved" && request.type === "Điều chỉnh chấm công" && !hr.attendance.some(item => item.id === request.attendanceId && item.employeeId === request.employeeId && item.resolution === "open" && (item.version ?? 1) === request.attendanceVersion)) throw new DemoError(409, "Bản công đã thay đổi.");
    if (input.decision === "approved" && request.type === "Đổi ca" && (!hr.shiftAssignments.some(item => item.id === request.shiftAssignmentId && item.employeeId === request.employeeId && item.date === request.date)
      || hasLeave(request.employeeId, request.date, leave.requests)
      || hr.periods.find(item => item.id === request.date.slice(0, 7))?.status !== "reconciling"
      || state.requests.some(item => item.type === "WFH" && item.employeeId === request.employeeId && item.date === request.date && item.status === "approved"))) throw new DemoError(409, "Ca đã đổi, kỳ không còn mở hoặc ngày đã có nghỉ/WFH.");
    request.status = input.decision === "approved" && ["Nghỉ việc", "Điều chỉnh chấm công"].includes(request.type) ? "hr-review" : input.decision;
    request.note = input.note;
    audit(state, user, "DECIDE_STAFF_REQUEST", request.id, input.decision);
    return request;
  });
}

export async function finishStaffRequest(token: string, input: z.infer<typeof staffDecisionSchema> & { caseId?: string }) {
  return transaction(state => {
    const user = actor(state, token);
    const { hr } = operationsFor(state);
    const request = state.requests.find(item => item.id === input.id && item.status === "hr-review");
    if (!request?.employeeId || !inScope(user, request.employeeId, hr.employees) || request.employeeId === user.employeeId) throw new DemoError(404, "Không có đơn cần đối soát trong phạm vi.");
    if (request.type === "Điều chỉnh chấm công") {
      requireCode(state, user, "hr.attendance.manage");
      if (!hr.attendance.some(item => item.id === request.attendanceId && item.resolution === input.decision)) throw new DemoError(409, "Cần lưu đối soát bản công trước.");
    } else if (request.type === "Nghỉ việc") {
      requireCode(state, user, "hr.offboarding.manage");
      if (!input.caseId || !hr.cases.some(item => item.id === input.caseId && item.kind === "offboarding" && item.employeeId === request.employeeId && !item.cancelledAt)) throw new DemoError(409, "Chưa có hồ sơ offboarding liên kết.");
    } else throw new DemoError(422, "Đơn này không có bước đối soát.");
    request.status = input.decision;
    request.note = input.caseId ? `Đã mở quy trình ${input.caseId}.` : input.note || request.note;
    audit(state, user, "FINISH_STAFF_REQUEST", request.id, input.decision);
    return request;
  });
}
