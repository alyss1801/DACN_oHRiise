import { initialHrState, type HrState } from "../../features/hr/hr-demo-data";
import { initialCommunicationStore } from "../../features/communications/communications-model";
import { effectiveLeaveEntitlement, initialLeaveStore, submitLeave, transitionLeave } from "../../features/leave/leave-model";
import type { LeavePortion, LeaveRequest, LeaveStore, LeaveType } from "../../features/leave/leave-model";
import { applyWfhCommand, emptyWfhStore, reviewWfhSession } from "../../features/wfh/wfh-model";
import type { WfhCommand, WfhReviewCommand, WfhStore } from "../../features/wfh/wfh-model";
import { actor, allowedCodes, audit, businessDate, DemoError, inScope, requireCode } from "./service";
import { transaction } from "./repository";
import type { DemoDatabase, StoredUser } from "./types";

const demoContractTerms = [
  { employeeId: "OH-0266", remainingDays: 14 },
  { employeeId: "OH-0184", remainingDays: 30 },
  { employeeId: "OH-0091", remainingDays: 60 },
  { employeeId: "OH-0001", remainingDays: 90 },
];

function addDemoContracts(hr: HrState) {
  const missing = demoContractTerms.filter(({ employeeId }) =>
    hr.employees.some(person => person.id === employeeId && person.status !== "inactive")
    && !hr.contracts.some(contract => contract.id === `HD-DEMO-${employeeId}`),
  );
  if (!missing.length) return;
  const startsAt = businessDate();
  for (const { employeeId, remainingDays } of missing) {
    const end = new Date(`${startsAt}T00:00:00Z`);
    end.setUTCDate(end.getUTCDate() + remainingDays - 1);
    hr.contracts.push({
      id: `HD-DEMO-${employeeId}`,
      employeeId,
      type: "Xác định thời hạn",
      startsAt,
      endsAt: end.toISOString().slice(0, 10),
      status: "active",
      document: "demo",
      ownerId: "OH-0091",
      version: 1,
      note: "Hợp đồng mẫu dùng để minh họa thời hạn trong oHRiise.",
    });
  }
}

export function operationsFor(state: DemoDatabase) {
  const operations = state.operations ??= {
    hr: structuredClone(initialHrState),
    leave: structuredClone(initialLeaveStore),
    wfh: structuredClone(emptyWfhStore),
    communications: { ...structuredClone(initialCommunicationStore), mail: [...(state.mobileMail ?? []), ...structuredClone(initialCommunicationStore.mail)] },
  };
  addDemoContracts(operations.hr);
  return operations;
}

function visibleLeave(state: DemoDatabase, user: StoredUser): LeaveStore {
  const { hr, leave } = operationsFor(state);
  const codes = allowedCodes(state, user);
  return { ...leave, requests: leave.requests.filter(item => item.employeeId === user.employeeId
    || inScope(user, item.employeeId, hr.employees) && (codes.includes("hr.leave.manage")
      || item.managerId === user.employeeId && codes.includes("leave.approve"))) };
}

export async function readLeaves(token: string) {
  return transaction(state => visibleLeave(state, actor(state, token)));
}

type LeaveInput = Pick<LeaveRequest, "from" | "to" | "reason" | "handover"> & { type: LeaveType; portion: LeavePortion; key: string };

export async function createLeave(token: string, input: LeaveInput) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "leave.self.request");
    const ops = operationsFor(state);
    const id = `LV-${user.employeeId}-${input.key}`;
    const existing = ops.leave.requests.find(item => item.id === id);
    const { type, from, to, portion, reason, handover } = input;
    if (existing) {
      if (existing.type !== type || existing.from !== from || existing.to !== to || existing.portion !== portion || existing.reason !== reason || existing.handover !== handover) throw new DemoError(409, "Lần gửi trước có nội dung khác.");
      return visibleLeave(state, user);
    }
    const person = ops.hr.employees.find(item => item.id === user.employeeId && item.status !== "inactive");
    const manager = state.users.find(item => item.employeeId === person?.managerId && item.account.status === "active" && allowedCodes(state, item).includes("leave.approve") && inScope(item, user.employeeId, ops.hr.employees));
    const hr = state.users.find(item => item.role === "hr" && item.id !== user.id && item.account.status === "active" && allowedCodes(state, item).includes("hr.leave.manage") && inScope(item, user.employeeId, ops.hr.employees));
    if (!person || !manager || !hr) throw new DemoError(422, "Hồ sơ chưa có tuyến duyệt nghỉ phép đang hoạt động.");
    const policy = effectiveLeaveEntitlement(ops.hr.policies, from);
    if (!policy) throw new DemoError(422, "Chưa có chính sách phép áp dụng cho ngày này.");
    if (state.requests.some(item => item.type === "WFH" && item.employeeId === person.id && item.status !== "rejected" && item.date >= from && item.date <= to)) throw new DemoError(409, "Ngày nghỉ trùng đơn WFH đang hiệu lực.");
    const result = submitLeave(ops.leave, { id, employeeId: person.id, managerId: manager.employeeId, hrReviewerId: hr.employeeId, type, from, to, portion, reason, handover }, new Date().toISOString(), ops.hr.leaveAdjustments[person.id] ?? 0, businessDate(), policy, manager.id === hr.id);
    if (!result.ok) throw new DemoError(422, result.error);
    ops.leave = result.store;
    audit(state, user, "SUBMIT_LEAVE", id, "Gửi đơn nghỉ.");
    return visibleLeave(state, user);
  });
}

export async function actOnLeave(token: string, id: string, action: Parameters<typeof transitionLeave>[3], note: string) {
  return transaction(state => {
    const user = actor(state, token);
    const ops = operationsFor(state);
    const current = visibleLeave(state, user).requests.find(item => item.id === id);
    if (!current) throw new DemoError(404, "Không tìm thấy đơn nghỉ trong phạm vi.");
    const owner = current.employeeId === user.employeeId;
    const ownerAction = action === "withdraw" || action === "request-cancellation";
    if (ownerAction !== owner) throw new DemoError(403, "Tài khoản không xử lý được bước này.");
    requireCode(state, user, owner ? "leave.self.request" : current.status === "manager-pending" ? "leave.approve" : "hr.leave.manage");
    if (action === "approve-cancellation" && ops.hr.periods.some(period => period.status !== "reconciling" && period.id >= current.from.slice(0, 7) && period.id <= current.to.slice(0, 7))) throw new DemoError(409, "Đơn đã nằm trong kỳ công chốt.");
    const result = transitionLeave(ops.leave, id, user.employeeId, action, note, new Date().toISOString());
    if (!result.ok) throw new DemoError(409, result.error);
    ops.leave = result.store;
    audit(state, user, "DECIDE_LEAVE", id, action, current.status, result.request.status);
    return visibleLeave(state, user);
  });
}

function visibleWfh(state: DemoDatabase, user: StoredUser): WfhStore {
  const { hr, wfh } = operationsFor(state);
  const canReview = allowedCodes(state, user).includes("hr.timesheets.manage");
  return { ...wfh, sessions: wfh.sessions.filter(session => session.employeeId === user.employeeId
    || canReview && inScope(user, session.employeeId, hr.employees)) };
}

export async function readWfhSessions(token: string) {
  return transaction(state => visibleWfh(state, actor(state, token)));
}

export async function changeWfhSession(token: string, input: Pick<WfhCommand, "action" | "requestId" | "expectedVersion" | "reportText">) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "leave.self.request");
    const ops = operationsFor(state);
    const request = state.requests.find(item => item.id === input.requestId && item.employeeId === user.employeeId);
    if (!request) throw new DemoError(404, "Không có đơn WFH của tài khoản này.");
    const result = applyWfhCommand(ops.wfh, request, { ...input, employeeId: user.employeeId, at: new Date().toISOString(), businessDate: businessDate(), periodStatus: ops.hr.periods.find(item => item.id === request.date.slice(0, 7))?.status });
    if (!result.ok) throw new DemoError(409, result.error);
    ops.wfh = result.store;
    audit(state, user, "WFH_SESSION", request.id, input.action);
    return { store: visibleWfh(state, user), session: result.session };
  });
}

export async function reconcileWfhSession(token: string, input: Pick<WfhReviewCommand, "requestId" | "expectedVersion" | "decision" | "reason">) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "hr.timesheets.manage");
    const ops = operationsFor(state);
    const request = state.requests.find(item => item.id === input.requestId);
    if (!request?.employeeId || !inScope(user, request.employeeId, ops.hr.employees)) throw new DemoError(404, "Không có phiên WFH trong phạm vi.");
    const result = reviewWfhSession(ops.wfh, request, {
      ...input, employeeId: request.employeeId, actorId: user.employeeId, actor: user.name, at: new Date().toISOString(),
      periodStatus: ops.hr.periods.find(item => item.id === request.date.slice(0, 7))?.status,
      hasRawAttendance: ops.hr.attendance.some(item => item.employeeId === request.employeeId && item.date === request.date),
      hasApprovedLeave: ops.leave.requests.some(item => item.employeeId === request.employeeId && ["approved", "cancellation-pending"].includes(item.status) && request.date >= item.from && request.date <= item.to),
    });
    if (!result.ok) throw new DemoError(409, result.error);
    ops.wfh = result.store;
    audit(state, user, "RECONCILE_WFH", request.id, input.decision);
    return { store: visibleWfh(state, user), session: result.session };
  });
}
