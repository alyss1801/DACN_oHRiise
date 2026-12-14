import { createHash } from "node:crypto";
import { applyAdminAccess } from "../authorization/admin-access";
import { getPersona } from "../authorization/personas";
import type { HrActionName, HrActions } from "../../features/hr/hr-actions";
import { hrActions } from "../../features/hr/hr-actions";
import { approvedLeaveDates } from "../../features/hr/attendance-model";
import { effectiveLeaveEntitlement, leaveBalance } from "../../features/leave/leave-model";
import type { HrState } from "../../features/hr/hr-demo-data";
import { operationsFor } from "./operations";
import { actor, allowedCodes, audit, businessDate, DemoError, inScope, requireCode } from "./service";
import { hrCommandArgs } from "./hr-command-schema";
import { transaction } from "./repository";
import type { DemoDatabase, StoredUser } from "./types";

export function backendHrProfile(state: DemoDatabase, user: StoredUser) {
  const persona = { employee: "employee", "team-lead": "team-lead", hr: "hr-total", admin: "system-admin" } as const;
  return { ...applyAdminAccess(getPersona(persona[user.role]), {
    employeeId: user.employeeId, status: user.account.status, scope: user.account.scope.type, target: user.account.scope.target,
    branch: user.account.branch, department: user.account.department, allowedCodes: allowedCodes(state, user),
  }), employeeId: user.employeeId };
}

function hrSnapshot(state: DemoDatabase, user: StoredUser): HrState {
  const { hr } = operationsFor(state);
  const codes = new Set(allowedCodes(state, user));
  const scoped = (employeeId: string) => inScope(user, employeeId, hr.employees);
  const managesPeople = codes.has("hr.employee.manage");
  const managesAssets = codes.has("hr.assets.manage");
  const managesAccounts = codes.has("admin.accounts.manage");
  const team = codes.has("team.manage");
  const seesAttendance = codes.has("hr.attendance.manage") || codes.has("hr.timesheets.manage") || team;
  const seesCases = codes.has("hr.onboarding.manage") || codes.has("hr.offboarding.manage");
  const seesRecruitment = codes.has("hr.recruitment.manage");
  const mine = (id: string) => id === user.employeeId;
  const inBranch = (branch: string) => user.account.scope.type === "company" || branch === (user.account.scope.target ?? user.account.branch);
  const selects = (id: string, permitted: boolean) => mine(id) || permitted && scoped(id);
  const involvedAssets = hr.assets.filter(item => item.holderId && mine(item.holderId) || managesAssets && inBranch(item.branch));
  return {
    ...hr,
    employees: hr.employees.map(person => selects(person.id, managesPeople) ? person : { ...person, phone: "", address: "" }),
    contracts: hr.contracts.filter(item => selects(item.employeeId, codes.has("hr.contract.manage"))),
    assets: involvedAssets,
    assetHandovers: hr.assetHandovers.filter(item => selects(item.employeeId, managesAssets) && (mine(item.employeeId) || involvedAssets.some(asset => asset.id === item.assetId))),
    attendance: hr.attendance.filter(item => selects(item.employeeId, seesAttendance)),
    shiftAssignments: hr.shiftAssignments.filter(item => selects(item.employeeId, seesAttendance)),
    selfPunches: hr.selfPunches.filter(item => selects(item.employeeId, seesAttendance)),
    attendanceAdjustments: hr.attendanceAdjustments.filter(item => selects(item.employeeId, seesAttendance)),
    attendanceConfirmations: hr.attendanceConfirmations.filter(item => selects(item.employeeId, seesAttendance)),
    attendanceExplanations: hr.attendanceExplanations.filter(item => selects(item.employeeId, seesAttendance)),
    activities: hr.activities.filter(item => item.employeeId ? selects(item.employeeId, managesPeople || seesCases || seesAttendance || codes.has("hr.leave.manage")) : [...codes].some(code => ["hr.command.view", "hr.timesheets.manage", "admin.system.configure"].includes(code))).slice(0, 150),
    periods: hr.periods.map(item => ({ ...item, snapshots: item.snapshots?.map(snapshot => ({
      ...snapshot,
      rows: snapshot.rows.filter(row => selects(row.employeeId, seesAttendance)),
      leaveDates: snapshot.leaveDates.filter(row => selects(row.employeeId, seesAttendance)),
      wfhDays: snapshot.wfhDays?.filter(row => selects(row.employeeId, seesAttendance)),
    })) })),
    exports: codes.has("hr.timesheets.manage") || codes.has("hr.misa.configure") ? hr.exports.filter(item => inBranch(item.branch)) : [],
    leaveAdjustments: Object.fromEntries(Object.entries(hr.leaveAdjustments).filter(([id]) => selects(id, codes.has("hr.leave.manage") || managesPeople))),
    cases: hr.cases.filter(item => selects(item.employeeId, seesCases || managesAccounts)).map(item =>
      managesAccounts && item.kind === "offboarding" ? { ...item, hasUnreturnedAssets: hr.assets.some(asset => asset.holderId === item.employeeId) } : item),
    probationReviews: hr.probationReviews.filter(item => selects(item.employeeId, codes.has("hr.probation.manage") || team)),
    policies: hr.policies.filter(item => item.status !== "draft" || codes.has("hr.policies.manage")),
    requisitions: seesRecruitment ? hr.requisitions.filter(item => inBranch(item.branch)) : [],
    candidates: seesRecruitment ? hr.candidates.filter(item => hr.requisitions.some(req => req.id === item.requisitionId && inBranch(req.branch))) : [],
    organization: { ...hr.organization, changes: codes.has("hr.organization.manage") ? hr.organization.changes.filter(item => inBranch(item.branch)) : [] },
  };
}

export async function readHrOperations(token: string) {
  return transaction(state => hrSnapshot(state, actor(state, token)));
}

export async function runHrCommand(token: string, input: { action: string; key: string; args: unknown[] }) {
  if (!Object.hasOwn(hrCommandArgs, input.action)) throw new DemoError(404, "Không có thao tác nhân sự tương ứng.");
  const action = input.action as HrActionName;
  return transaction(state => {
    const user = actor(state, token);
    const ops = operationsFor(state);
    const hr = ops.hr;
    const effective = backendHrProfile(state, user);
    const args = hrCommandArgs[action].parse(input.args) as unknown[];
    const now = new Date();
    const today = businessDate();
    const stamp = now.toISOString();
    const commandHash = createHash("sha256").update(JSON.stringify([action, args])).digest("hex");
    const replay = state.commands.find(item => item.userId === user.id && item.key === input.key);
    if (replay) {
      if (replay.hash !== commandHash) throw new DemoError(409, "Mã thao tác đã dùng với nội dung khác.");
      return { state: hrSnapshot(state, user), id: replay.requestId || undefined };
    }
    const need = (code: string) => requireCode(state, user, code);
    const deny = () => { throw new DemoError(403, "Dữ liệu không thuộc phạm vi được cấp."); };
    const scope = (employeeId: string | undefined) => {
      if (!employeeId || !hr.employees.some(person => person.id === employeeId) || !inScope(user, employeeId, hr.employees)) deny();
    };
    const branch = (value: string, department?: string) => {
      const access = user.account.scope;
      if (access.type !== "company" && !(access.type === "branch" && access.target === value) && !(access.type === "department" && access.target === department && user.account.branch === value)) deny();
    };
    const employeeId = args[0] as string;
    const caseRecord = () => hr.cases.find(item => item.id === args[0]);
    const recordOwner = (items: { id: string; employeeId: string }[]) => items.find(item => item.id === args[0])?.employeeId;

    switch (action) {
      case "createEmployee": {
        need("hr.employee.manage");
        const input = args[0] as HrState["employees"][number];
        branch(input.branch, input.department);
        if (input.status === "inactive") throw new DemoError(422, "Hồ sơ mới phải đang làm hoặc thử việc.");
        break;
      }
      case "updateEmployee":
        if (employeeId !== user.employeeId || Object.keys(args[1] as object).some(key => !["phone", "address"].includes(key))) need("hr.employee.manage");
        scope(employeeId);
        break;
      case "createContract": {
        need("hr.contract.manage");
        const contract = args[0] as HrState["contracts"][number];
        scope(contract.employeeId);
        args[0] = { ...contract, ownerId: user.employeeId, status: "draft", document: "missing" };
        break;
      }
      case "markContractSigned":
      case "verifyContract":
        need("hr.contract.manage"); scope(recordOwner(hr.contracts));
        if (action === "verifyContract") args[1] = user.name;
        break;
      case "applyAssetAction": {
        const command = args[0] as Parameters<HrActions["applyAssetAction"]>[0];
        const asset = hr.assets.find(item => item.id === command.assetId);
        if (command.type === "acknowledge") {
          if (asset?.holderId !== user.employeeId || command.employeeId !== user.employeeId) deny();
        } else {
          need("hr.assets.manage");
          if (!asset) deny();
          if (asset?.holderId) scope(asset.holderId);
          else branch(asset?.branch ?? "");
          if ("employeeId" in command) scope(command.employeeId);
        }
        args[0] = { ...command, actorId: user.employeeId, at: stamp };
        break;
      }
      case "resolveAttendance": {
        need("hr.attendance.manage");
        const command = args[0] as Parameters<HrActions["resolveAttendance"]>[0];
        scope(hr.attendance.find(item => item.id === command.attendanceId)?.employeeId);
        args[0] = { ...command, actor: user.name, at: stamp, businessDate: today, businessTime: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" }).format(now) };
        break;
      }
      case "punchAttendance":
        need("attendance.self.read");
        if (ops.leave.requests.some(item => item.employeeId === user.employeeId && ["approved", "cancellation-pending"].includes(item.status) && item.from <= today && item.to >= today)) throw new DemoError(409, "Ngày này có phép đã duyệt.");
        break;
      case "confirmAttendance": {
        const command = args[0] as Parameters<HrActions["confirmAttendance"]>[0];
        const target = hr.attendance.find(item => item.id === command.attendanceId)?.employeeId;
        if (command.decision === "exception") { need("hr.attendance.manage"); scope(target); }
        else if (target !== user.employeeId) deny();
        if (command.employeeId !== target) deny();
        args[0] = { ...command, actor: user.name, actorId: user.employeeId, at: stamp };
        break;
      }
      case "submitAttendanceExplanationAction":
        if (recordOwner(hr.attendance) !== user.employeeId) deny();
        break;
      case "reviewAttendanceExplanationAction":
        need("team.manage"); scope(recordOwner(hr.attendanceExplanations));
        break;
      case "assignProbation":
      case "decideProbation":
        need("hr.probation.manage"); scope(action === "assignProbation" ? employeeId : recordOwner(hr.probationReviews));
        break;
      case "saveProbationDraft":
      case "evaluateProbation":
        need("team.manage"); scope(recordOwner(hr.probationReviews));
        break;
      case "openPeriod":
      case "closePeriod":
      case "reopenPeriod":
        need("hr.timesheets.manage");
        if (user.account.scope.type !== "company") deny();
        if (action === "closePeriod") { args[1] = user.name; args[2] = approvedLeaveDates(ops.leave.requests, employeeId); }
        break;
      case "recordExport":
        need("reports.export");
        if (user.account.scope.type !== "company") branch(args[1] as string);
        break;
      case "adjustLeave": {
        need("hr.leave.manage"); scope(employeeId);
        const policy = effectiveLeaveEntitlement(hr.policies, today);
        if (!policy || Math.abs(args[1] as number) < .5 || (args[2] as string).length < 8 || leaveBalance(ops.leave, employeeId, hr.leaveAdjustments[employeeId], policy.days, today.slice(0, 4)).available + (args[1] as number) < 0) throw new DemoError(422, "Số dư hoặc lý do điều chỉnh chưa hợp lệ.");
        break;
      }
      case "createCase": {
        const offboarding = args[1] === "offboarding";
        need(offboarding ? "hr.offboarding.manage" : "hr.onboarding.manage");
        scope(employeeId);
        const details = args[2] as Parameters<HrActions["createCase"]>[2];
        if (offboarding && details?.sourceType === "employee-request" && !state.requests.some(item =>
          item.id === details.sourceReference && item.employeeId === employeeId && item.type === "Nghỉ việc" && item.status === "hr-review"
        )) throw new DemoError(409, "Đơn nghỉ việc chưa đến bước xử lý của HR.");
        break;
      }
      case "changeOffboarding":
      case "completeCaseTask": {
        const item = caseRecord();
        scope(item?.employeeId);
        need(item?.kind === "offboarding" ? "hr.offboarding.manage" : "hr.onboarding.manage");
        break;
      }
      case "completeAccountOnboarding": {
        need("admin.accounts.manage");
        const item = caseRecord();
        const account = state.users.find(entry => entry.account.id === args[1] && entry.employeeId === item?.employeeId && ["pending", "active"].includes(entry.account.status));
        if (!account) deny();
        break;
      }
      case "completeAccountOffboarding": {
        need("admin.accounts.manage");
        const targetId = caseRecord()?.employeeId;
        const account = state.users.find(entry => entry.employeeId === targetId);
        if (!account || account.role === "admin" || account.id === user.id) deny();
        break;
      }
      case "savePolicyDraft":
      case "publishPolicy":
        need("hr.policies.manage");
        if (user.account.scope.type !== "company") deny();
        break;
      case "createRequisition": {
        need("hr.recruitment.manage");
        const req = args[0] as HrState["requisitions"][number]; branch(req.branch, req.department); break;
      }
      case "createCandidate":
      case "updateCandidate":
      case "convertCandidate": {
        need("hr.recruitment.manage");
        const reqId = action === "createCandidate" ? (args[0] as HrState["candidates"][number]).requisitionId : hr.candidates.find(item => item.id === args[0])?.requisitionId;
        const req = hr.requisitions.find(item => item.id === reqId);
        if (!req) throw new DemoError(404, "Không tìm thấy vị trí tuyển dụng.");
        branch(req.branch, req.department);
        if (action === "createCandidate" && hr.candidates.some(item => item.email.toLowerCase() === (args[0] as HrState["candidates"][number]).email.toLowerCase())) throw new DemoError(409, "Email ứng viên đã tồn tại.");
        break;
      }
      case "updateOrganization": {
        need("hr.organization.manage");
        const command = args[0] as Parameters<HrActions["updateOrganization"]>[0];
        if (command.type === "transfer") {
          for (const employeeId of command.employeeIds) scope(employeeId);
          command.pendingRequestIds = state.requests.filter(item => item.employeeId && command.employeeIds.includes(item.employeeId) && item.status === "pending").map(item => item.id);
          const managerChanges = hr.employees.filter(item => command.employeeIds.includes(item.id) && command.managerId !== undefined && item.managerId !== command.managerId);
          if (managerChanges.some(person => state.requests.some(item => item.employeeId === person.id && item.status === "pending")
            || ops.leave.requests.some(item => item.employeeId === person.id && item.status === "manager-pending")
            || hr.probationReviews.some(item => item.employeeId === person.id && item.status === "assigned")
            || hr.attendanceExplanations.some(item => item.employeeId === person.id && item.status === "submitted")
          )) throw new DemoError(409, "Hoàn tất các tác vụ đang chờ quản lý trực tiếp trước khi đổi tuyến báo cáo.");
        }
        args[1] = effective;
        break;
      }
    }

    const actions = hrActions(hr, { session: effective, id: input.key.toUpperCase(), now, businessDate: today, businessRequests: state.requests, wfhStore: ops.wfh });
    const execute = actions[action] as (...args: unknown[]) => unknown;
    const result = execute(...args);
    const next = actions.getState();
    if (result && typeof result === "object" && "ok" in result && result.ok === false) throw new DemoError(409, "error" in result ? String(result.error) : "Không thể lưu thao tác.");
    if (result === false || result === null || next === hr) throw new DemoError(409, "Dữ liệu đã thay đổi hoặc chưa đủ điều kiện.");
    ops.hr = next;
    if (action === "updateOrganization" || action === "updateEmployee") {
      for (const user of state.users) {
        const person = next.employees.find(item => item.id === user.employeeId);
        if (!person) continue;
        Object.assign(user.account, { name: person.name, initials: person.initials, position: person.position, branch: person.branch,
          department: person.department, team: person.primaryTeamId ?? "—", employmentType: person.employmentType, startDate: person.startDate,
          manager: next.employees.find(item => item.id === person.managerId)?.name ?? "Chưa gán" });
        user.name = person.name;
      }
    }
    if (action === "resolveAttendance") {
      const resolution = args[0] as Parameters<HrActions["resolveAttendance"]>[0];
      if (resolution.resolution === "approved" || resolution.resolution === "rejected") {
        for (const request of state.requests) if (request.status === "hr-review" && request.type === "Điều chỉnh chấm công" && request.attendanceId === resolution.attendanceId) {
          request.status = resolution.resolution;
          request.note = resolution.reason;
        }
      }
    }
    if (action === "createCase" && args[1] === "offboarding" && typeof result === "string") {
      const details = args[2] as Parameters<HrActions["createCase"]>[2];
      const request = details?.sourceType === "employee-request" && state.requests.find(item => item.id === details.sourceReference);
      if (request) {
        request.status = "approved";
        request.note = `Đã mở quy trình ${result}.`;
      }
    }
    if (action === "completeAccountOffboarding") {
      const account = state.users.find(item => item.employeeId === caseRecord()?.employeeId)!;
      account.account.status = "inactive"; account.version++;
      state.sessions = state.sessions.filter(item => item.userId !== account.id);
    }
    if (action === "completeAccountOnboarding") {
      const account = state.users.find(item => item.account.id === args[1])!;
      account.account.status = "active"; account.version++;
    }
    const id = typeof result === "string" ? result : result && typeof result === "object" && "id" in result
      ? String(result.id) : action === "assignProbation" && result && typeof result === "object" && "review" in result
        ? (result.review as HrState["probationReviews"][number]).id : "";
    state.commands.push({ userId: user.id, key: input.key, hash: commandHash, requestId: id });
    audit(state, user, "HR_COMMAND", id || action, action);
    return { state: hrSnapshot(state, user), id: id || undefined };
  });
}
