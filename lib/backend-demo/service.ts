import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { initialAccounts, initialTemplates, permissionCatalog } from "../../features/admin/iam/mock-data";
import { initialHrState } from "../../features/hr/hr-demo-data";
import { validateWfhPlan } from "../../features/wfh/wfh-plan-model";
import { transaction } from "./repository";
import type { DemoDatabase, DemoRole, DemoState, DemoUser, MobileMailbox, MobileMailAction, MobileMailInput, StoredUser } from "./types";
import { changeMail, mailbox, sendMail } from "../../features/communications/communications-model";
import type { Account, AccessTemplate } from "../../features/admin/iam/types";
import type { AuditEvent } from "../../features/demo/demo-data-context";
import { workflowErrors, workflowSchema, type WorkflowDraft } from "../workflow-designer/model";
import { generateWorkflow, workflowProviderConfig } from "../workflow-designer/provider";

export class DemoError extends Error { constructor(public status: number, message: string) { super(message); } }
const fail = (status: number, message: string): never => { throw new DemoError(status, message); };
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const businessDate = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const identities: { role: DemoRole; employeeId: string }[] = [{ role: "employee", employeeId: "OH-0266" }, { role: "hr", employeeId: "OH-0091" }, { role: "admin", employeeId: "OH-0001" }];

export async function seedBackend(passwords: Record<"employee" | "hr" | "admin", string> & Partial<Record<"team-lead", string>>) {
  for (const password of Object.values(passwords)) if (password.length < 12) fail(400, "Mật khẩu mẫu cần ít nhất 12 ký tự.");
  return transaction((state) => {
    if (state.users.length) fail(409, "Dataset đã có tài khoản; seed không ghi đè dữ liệu hiện tại.");
    state.templates = structuredClone(initialTemplates);
    const seedIdentities = passwords["team-lead"] ? [...identities, { role: "team-lead" as const, employeeId: "OH-0184" }] : identities;
    state.users = seedIdentities.map(({ role, employeeId }) => {
      const base = initialAccounts.find((account) => account.employeeId === employeeId);
      if (!base) throw new Error("SEED_IDENTITY_MISSING");
      const account = structuredClone(base);
      // Linh is a real seeded direct report of HR Lan; no extra approver or self-approval.
      if (role === "employee") { account.templateIds = ["tpl-employee"]; account.scope = { type: "self" }; }
      const salt = randomBytes(16).toString("hex");
      return { id: `demo-${role}`, role, employeeId, email: base.email, name: base.name, account, salt, passwordHash: scryptSync(passwords[role]!, salt, 64).toString("hex"), version: 1 };
    });
    return state.users.map(({ email, role, name }) => ({ email, role, name }));
  });
}

export function scopeContains(source: StoredUser["account"]["scope"], target: StoredUser["account"]["scope"]) {
  return source.type === "company" || source.type === target.type && source.target === target.target && source.type !== "self";
}
export function allowedCodes(state: DemoDatabase, user: StoredUser, includeDelegations = true): string[] {
  // Add the replacement demo capability once, preserving all existing accounts,
  // overrides and business records. Explicit deny remains authoritative.
  if (!state.workflowPermissionVersion) {
    for (const template of state.templates) if (["tpl-hr", "tpl-system-admin"].includes(template.id) && !template.permissionCodes.includes("workflow.design")) template.permissionCodes.push("workflow.design");
    state.workflowPermissionVersion = 1;
  }
  if (user.account.status !== "active") return [];
  return permissionCatalog.filter((permission) => {
    const source = state.templates.some((template) => template.status === "active" && user.account.templateIds.includes(template.id) && template.permissionCodes.includes(permission.code));
    const override = user.account.overrides[permission.code];
    const delegated = includeDelegations && state.delegations?.some(item => {
      if (item.toId !== user.account.id || item.permissionCode !== permission.code || item.status !== "approved" || item.startsAt > businessDate() || item.endsAt < businessDate() || !scopeContains(item.scope, user.account.scope)) return false;
      const from = state.users.find(entry => entry.account.id === item.fromId);
      return from && scopeContains(from.account.scope, item.scope) && allowedCodes(state, from, false).includes(item.permissionCode);
    });
    return permission.protected && source || override === "allow" || override !== "deny" && (source || delegated);
  }).map((permission) => permission.code);
}
export function requireCode(state: DemoDatabase, user: StoredUser, code: string) { if (!allowedCodes(state, user).includes(code)) fail(403, "Bạn không có quyền thực hiện hành động này."); }
export function publicUser(state: DemoDatabase, user: StoredUser): DemoUser {
  return { id: user.id, employeeId: user.employeeId, email: user.email, name: user.name, role: user.role, version: user.version, branch: user.account.branch, department: user.account.department, scope: user.account.scope, allowedCodes: allowedCodes(state, user), templateNames: state.templates.filter((template) => template.status === "active" && user.account.templateIds.includes(template.id)).map((template) => template.name),
    governance: { reviews: Boolean(state.accessReviews?.some(item => item.reviewerId === user.account.id)), delegations: Boolean(state.delegations?.some(item => [item.approverId, item.fromId, item.toId].includes(user.account.id))) },
  };
}
export function actor(state: DemoDatabase, token: string) {
  const session = state.sessions.find((item) => item.hash === digest(token) && item.expiresAt > Date.now());
  const user = state.users.find((item) => item.id === session?.userId && item.account.status === "active");
  if (!user) return fail(401, "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
  return user;
}
export function audit(state: DemoDatabase, user: StoredUser, action: string, target: string, reason: string, before?: string, after?: string) {
  state.audit.unshift({ id: randomUUID(), at: new Date().toISOString(), actorId: user.id, action, target, reason, before, after });
}
export async function login(email: string, password: string) {
  return transaction((state) => {
    if (!state.users.length) return { error: "Chưa seed tài khoản backend. Chạy npm run demo:seed.", status: 503 };
    const key = digest(email.trim().toLowerCase());
    const failure = state.failures[key];
    if (failure && failure.count >= 5 && failure.until > Date.now()) return { error: "Thử đăng nhập quá nhiều lần; chờ 15 phút.", status: 429 };
    const user = state.users.find((item) => item.email.toLowerCase() === email.trim().toLowerCase());
    const calculated = scryptSync(password, user?.salt ?? "unknown-account", 64);
    if (!user || !timingSafeEqual(calculated, Buffer.from(user.passwordHash, "hex")) || user.account.status !== "active") {
      state.failures[key] = { count: failure && failure.until > Date.now() ? failure.count + 1 : 1, until: Date.now() + 900_000 };
      for (const [old, entry] of Object.entries(state.failures)) if (entry.until < Date.now()) delete state.failures[old];
      return { error: "Email hoặc mật khẩu không đúng.", status: 401 };
    }
    delete state.failures[key];
    const token = randomBytes(32).toString("base64url");
    state.sessions = state.sessions.filter((item) => item.expiresAt > Date.now());
    state.sessions.push({ hash: digest(token), userId: user.id, expiresAt: Date.now() + 8 * 3600_000 });
    audit(state, user, "LOGIN", user.id, "Đăng nhập backend");
    return { token, user: publicUser(state, user), status: 200 };
  });
}
export async function logout(token: string) {
  return transaction((state) => { state.sessions = state.sessions.filter((item) => item.hash !== digest(token)); });
}

export async function readIam(token: string) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "admin.permissions.assign");
    return { accounts: state.users.map((item) => ({ ...item.account, serverVersion: item.version, authMethod: "Mật khẩu backend", mfa: false, activeSessions: state.sessions.filter((session) => session.userId === item.id && session.expiresAt > Date.now()).length, failedLogins: state.failures[digest(item.email.toLowerCase())]?.count ?? 0 })), templates: state.templates, auditEvents: state.audit.slice(0, 100).map((entry) => ({ id: entry.id, accountId: state.users.find((item) => item.id === entry.target)?.account.id, actor: state.users.find((item) => item.id === entry.actorId)?.name ?? entry.actorId, action: entry.action, timestamp: entry.at, previousValue: entry.before ?? "—", newValue: entry.after ?? entry.reason })) };
  });
}
export async function readAudit(token: string): Promise<AuditEvent[]> {
  return transaction(state => {
    requireCode(state, actor(state, token), "admin.system.configure");
    const format = { timeZone: "Asia/Ho_Chi_Minh" };
    return state.audit.slice(0, 250).map(entry => {
      const at = new Date(entry.at);
      return {
        id: entry.id, time: at.toLocaleTimeString("vi-VN", format), date: at.toLocaleDateString("vi-VN", format),
        actor: state.users.find(user => user.id === entry.actorId)?.name ?? entry.actorId,
        action: entry.action, target: entry.target, result: "success", source: "Backend",
        detail: [entry.reason, entry.before && entry.after ? `${entry.before} → ${entry.after}` : ""].filter(Boolean).join(" · "),
      };
    });
  });
}
export async function readIntegrations(token: string) {
  return transaction(state => {
    requireCode(state, actor(state, token), "integration.configure");
    return {
      database: process.env.DATABASE_URL ? "PostgreSQL" : "SQLite",
      aiConfigured: workflowProviderConfig().configured,
    };
  });
}
export async function assignAccess(token: string, input: { accountId: string; expectedVersion: number; templateIds: string[]; overrides: Account["overrides"]; scope: Account["scope"] }) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "admin.permissions.assign");
    const target = state.users.find((entry) => entry.account.id === input.accountId);
    if (!target) return fail(404, "Không tìm thấy tài khoản backend.");
    if (target.id === user.id) return fail(400, "Không tự đổi quyền của phiên quản trị đang dùng; giữ tài khoản quản trị để tránh tự khóa.");
    if (target.version !== input.expectedVersion) return fail(409, "Quyền đã thay đổi; tải lại trước khi áp dụng.");
    if (!input.templateIds.includes("tpl-employee") || new Set(input.templateIds).size !== input.templateIds.length || input.templateIds.some((id) => !state.templates.some((template) => template.id === id && template.status === "active"))) return fail(400, "Mẫu quyền không hợp lệ; phải giữ Employee nền tảng.");
    const knownCodes = new Set(permissionCatalog.map((permission) => permission.code));
    if (Object.keys(input.overrides).some((code) => !knownCodes.has(code)) || permissionCatalog.some((permission) => permission.protected && input.overrides[permission.code] === "deny")) return fail(400, "Không thể từ chối quyền nền tảng hoặc dùng mã quyền không có trong danh mục.");
    if (["branch", "department"].includes(input.scope.type) && !initialHrState.employees.some((person) => (input.scope.type === "branch" ? person.branch : person.department) === input.scope.target)) return fail(400, "Phạm vi cần chi nhánh/phòng ban hợp lệ.");
    const before = JSON.stringify({ templateIds: target.account.templateIds, overrides: target.account.overrides, scope: target.account.scope });
    target.account = { ...target.account, templateIds: input.templateIds, overrides: input.overrides, scope: input.scope };
    target.version++;
    audit(state, user, "ASSIGN_ACCESS", target.id, "Áp dụng thay đổi IAM từ website", before, JSON.stringify({ templateIds: input.templateIds, overrides: input.overrides, scope: input.scope }));
    return publicUser(state, target);
  });
}
export async function saveAccessTemplate(token: string, input: Omit<AccessTemplate, "updatedAt" | "usageCount" | "version"> & { expectedVersion: number }) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "admin.permissions.assign");
    const existing = state.templates.find((item) => item.id === input.id);
    if ((existing?.version ?? 0) !== input.expectedVersion) return fail(409, "Mẫu đã thay đổi; tải lại trước khi lưu.");
    if (state.templates.some((item) => item.id !== input.id && item.code === input.code)) return fail(400, "Mã mẫu quyền đã tồn tại.");
    if (input.permissionCodes.some((code) => !permissionCatalog.some((permission) => permission.code === code))) return fail(400, "Mã quyền không tồn tại.");
    if (existing?.type === "system" && (input.type !== "system" || input.status !== "active" || existing.lockedCodes.some((code) => !input.permissionCodes.includes(code)) || JSON.stringify(input.lockedCodes) !== JSON.stringify(existing.lockedCodes))) return fail(400, "Mẫu hệ thống phải giữ quyền khóa và trạng thái hoạt động.");
    const next: AccessTemplate = { ...input, version: input.expectedVersion + 1, updatedAt: businessDate(), usageCount: state.users.filter((entry) => entry.account.templateIds.includes(input.id)).length };
    state.templates = [...state.templates.filter((item) => item.id !== input.id), next];
    for (const entry of state.users) if (entry.account.templateIds.includes(input.id)) entry.version++;
    audit(state, user, "SAVE_ACCESS_TEMPLATE", input.id, "Lưu mẫu quyền backend", String(existing?.version ?? 0), String(next.version));
    return next;
  });
}
export async function changeAccountStatus(token: string, input: { accountId: string; status: Account["status"]; expectedVersion: number }) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "admin.accounts.manage");
    const target = state.users.find((item) => item.account.id === input.accountId);
    if (!target) return fail(404, "Không có tài khoản.");
    if (target.id === user.id || target.role === "admin") return fail(400, "Giữ tài khoản Admin hoạt động trong demo.");
    if (target.version !== input.expectedVersion) return fail(409, "Tài khoản đã thay đổi.");
    const hr = state.operations?.hr ?? initialHrState;
    const person = hr.employees.find(item => item.id === target.employeeId);
    if (person?.status === "inactive" && input.status !== "inactive") return fail(409, "Hồ sơ nhân sự đã ngừng làm việc.");
    const openCases = hr.cases.filter(item => item.employeeId === target.employeeId && !item.completedAt && !item.cancelledAt);
    if (input.status === "inactive" && openCases.some(item => item.kind === "offboarding") || input.status === "active" && openCases.some(item => item.kind === "onboarding" && item.tasks.some(task => task.id === "account" && !task.doneAt))) return fail(409, "Hoàn tất bước tài khoản tại Tác vụ tài khoản.");
    const before = target.account.status; target.account.status = input.status; target.version++;
    if (input.status !== "active") state.sessions = state.sessions.filter((session) => session.userId !== target.id);
    audit(state, user, "CHANGE_ACCOUNT_STATUS", target.id, "Cập nhật trạng thái tài khoản", before, input.status);
    return publicUser(state, target);
  });
}
export function inScope(user: StoredUser, employeeId: string, employees = initialHrState.employees) {
  if (employeeId === user.employeeId) return true;
  const person = employees.find((item) => item.id === employeeId);
  if (!person) return false;
  const scope = user.account.scope;
  if (scope.type === "company") return true;
  if (scope.type === "branch") return person.branch === scope.target;
  if (scope.type === "department") return person.department === scope.target;
  return scope.type === "team" && person.managerId === user.employeeId;
}
function visibleRequests(state: DemoDatabase, user: StoredUser) {
  const codes = allowedCodes(state, user);
  return state.requests.filter((item) => item.employeeId === user.employeeId || inScope(user, item.employeeId ?? "", state.operations?.hr.employees) &&
    (codes.includes("leave.approve") && item.approverId === user.employeeId
      || item.type === "WFH" && codes.includes("hr.timesheets.manage")
      || item.type === "Điều chỉnh chấm công" && codes.includes("hr.attendance.manage")
      || item.type === "Nghỉ việc" && codes.includes("hr.offboarding.manage")));
}
export async function readState(token: string): Promise<DemoState> {
  return transaction((state) => {
    const user = actor(state, token);
    const canManage = allowedCodes(state, user).includes("admin.permissions.assign");
    return { user: publicUser(state, user), businessDate: businessDate(), requests: visibleRequests(state, user), accounts: canManage ? state.users.map((entry) => publicUser(state, entry)) : [], audit: canManage ? state.audit.slice(0, 60) : [] };
  });
}
export async function readRequest(token: string, id: string) {
  return transaction((state) => { const user = actor(state, token); const request = visibleRequests(state, user).find((item) => item.id === id); return request ?? fail(404, "Không tìm thấy yêu cầu trong phạm vi của bạn."); });
}

function mobileMailParticipants(state: DemoDatabase, token: string) {
  const user = actor(state, token);
  if (user.role !== "employee" && user.role !== "hr") return fail(403, "Email mobile dành cho hai tài khoản Nhân viên và HR.");
  const peerRole = user.role === "employee" ? "hr" : "employee";
  const peer = state.users.find((entry) => entry.role === peerRole && entry.account.status === "active");
  const participant = { key: user.id, name: user.name, address: user.email.toLowerCase(), initials: user.account.initials };
  const recipient = peer ? { key: peer.id, name: peer.name, address: peer.email.toLowerCase() } : null;
  return { participant, recipient };
}

export async function readMobileMailbox(token: string): Promise<MobileMailbox> {
  return transaction((state) => {
    const { participant, recipient } = mobileMailParticipants(state, token);
    const store = state.operations?.communications ?? { version: 1 as const, mail: state.mobileMail ?? [], announcements: [] };
    return {
      recipient: recipient && { name: recipient.name, address: recipient.address },
      inbox: mailbox(store, participant.address, "inbox"),
      sent: mailbox(store, participant.address, "sent"),
      messages: store.mail.filter((item) => item.from === participant.address || item.to === participant.address),
    };
  });
}

export async function sendMobileMail(token: string, input: MobileMailInput) {
  return transaction((state) => {
    const { participant, recipient } = mobileMailParticipants(state, token);
    if (!recipient) return fail(409, "Tài khoản nhận email chưa hoạt động.");
    const store = state.operations?.communications ?? { version: 1 as const, mail: state.mobileMail ?? [], announcements: [] };
    const id = `MOBILE-${participant.key}-${input.key}`;
    const previous = store.mail.find((item) => item.id === id);
    if (previous) {
      if (previous.subject !== input.subject.trim() || previous.body !== input.body.trim() || previous.to !== recipient.address) {
        return fail(409, "Lần gửi trước có nội dung khác. Hãy thử lại.");
      }
      return { id };
    }
    const result = sendMail(store, participant, [recipient], {
      ...input, id, to: recipient.address, at: new Date().toISOString(),
    });
    if (!result.ok) return fail(400, result.error);
    if (state.operations) state.operations.communications = result.store;
    else state.mobileMail = result.store.mail;
    return { id: result.id };
  });
}

export async function changeMobileMail(token: string, input: { id: string; action: MobileMailAction }) {
  return transaction((state) => {
    const { participant } = mobileMailParticipants(state, token);
    const result = changeMail(state.operations?.communications ?? { version: 1, mail: state.mobileMail ?? [], announcements: [] }, participant, input.id, input.action);
    if (!result.ok) return fail(404, result.error);
    if (state.operations) state.operations.communications = result.store;
    else state.mobileMail = result.store.mail;
    return { id: result.id };
  });
}
export async function submitWfh(token: string, input: { date: string; reason: string; key: string }) {
  return transaction((state) => {
    const user = actor(state, token);
    requireCode(state, user, "leave.self.request");
    const hash = digest(JSON.stringify({ date: input.date, reason: input.reason }));
    const previous = state.commands.find((item) => item.userId === user.id && item.key === input.key);
    if (previous) {
      if (previous.hash !== hash) return fail(409, "Khóa gửi yêu cầu đã được dùng với nội dung khác.");
      return state.requests.find((item) => item.id === previous.requestId)!;
    }
    const hr = state.operations?.hr ?? initialHrState;
    const employee = hr.employees.find((item) => item.id === user.employeeId);
    if (!employee) return fail(422, "Không có hồ sơ nhân sự.");
    const plan = validateWfhPlan({ employee, employees: hr.employees, date: input.date, today: businessDate(), requests: state.requests, leaves: state.operations?.leave.requests ?? [], periods: hr.periods, policies: hr.policies });
    if (!plan.ok) return fail(400, plan.error);
    const manager = state.users.find((item) => item.employeeId === plan.approverId && allowedCodes(state, item).includes("leave.approve"));
    if (!manager) return fail(400, "Quản lý trực tiếp chưa có tài khoản/quyền duyệt đang hoạt động.");
    const request = { id: `WFH-${randomUUID()}`, type: "WFH" as const, employeeId: employee.id, employee: employee.name, initials: employee.initials, submitted: new Date().toISOString(), detail: input.reason.trim(), date: input.date, status: "pending" as const, approverId: manager.employeeId, approverName: manager.name, wfhPolicyVersion: plan.policyVersion };
    state.requests.unshift(request);
    state.commands.push({ userId: user.id, key: input.key, hash, requestId: request.id });
    audit(state, user, "SUBMIT_WFH", request.id, "Đã gửi kế hoạch WFH; nội dung chỉ hiện với chủ đơn và người duyệt.");
    return request;
  });
}
export async function decideWfh(token: string, id: string, decision: "approved" | "rejected", note: string) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "leave.approve");
    const request = state.requests.find((item) => item.id === id);
    if (!request || request.type !== "WFH" || request.approverId !== user.employeeId || request.employeeId === user.employeeId || !inScope(user, request.employeeId ?? "", state.operations?.hr.employees)) return fail(403, "Không thuộc tuyến duyệt/phạm vi của bạn.");
    if (request.status !== "pending") return fail(409, "Yêu cầu đã được xử lý; tải lại trước khi tiếp tục.");
    if (decision === "rejected" && note.trim().length < 8) return fail(400, "Từ chối cần lý do ít nhất 8 ký tự.");
    request.status = decision; request.note = note.trim();
    audit(state, user, decision === "approved" ? "APPROVE_WFH" : "REJECT_WFH", id, "Đã ghi quyết định WFH; ghi chú nghiệp vụ nằm trong đơn được phân quyền.");
    return request;
  });
}
export async function changeReportGrant(token: string, targetId: string, mode: "inherit" | "allow" | "deny", reason: string, expectedVersion: number) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "admin.permissions.assign");
    const target = state.users.find((item) => item.id === targetId && item.role === "employee");
    if (!target) return fail(400, "Workspace demo chỉ thay đổi reports.view của tài khoản Nhân viên.");
    if (target.version !== expectedVersion) return fail(409, "Quyền đã thay đổi; tải lại và xem diff mới.");
    if (reason.trim().length < 8) return fail(400, "Cần lý do thay đổi ít nhất 8 ký tự.");
    const previous = target.account.overrides["reports.view"] ?? "inherit";
    target.account.overrides["reports.view"] = mode;
    target.version += 1;
    audit(state, user, "CHANGE_REPORT_PERMISSION", target.id, reason.trim(), previous, mode);
    return publicUser(state, target);
  });
}
export async function reports(token: string, requestedEmployeeId?: string) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "reports.view");
    // Technical Admin can see their own aggregate, never other HR records just by being Admin.
    const canSeeOthers = allowedCodes(state, user).includes("employee.read");
    const { employees } = state.operations?.hr ?? initialHrState;
    if (requestedEmployeeId && requestedEmployeeId !== user.employeeId && (!canSeeOthers || !inScope(user, requestedEmployeeId, employees))) return fail(403, "Nhân sự nằm ngoài phạm vi báo cáo được cấp.");
    const people = employees.filter((person) => (person.id === user.employeeId || canSeeOthers && inScope(user, person.id, employees)) && (!requestedEmployeeId || person.id === requestedEmployeeId));
    return people.map((person) => {
      const rows = state.requests.filter((item) => item.employeeId === person.id && item.type === "WFH");
      return { employeeId: person.id, name: person.name, submitted: rows.length, pending: rows.filter((item) => item.status === "pending").length, approved: rows.filter((item) => item.status === "approved").length, rejected: rows.filter((item) => item.status === "rejected").length };
    });
  });
}

export async function listWorkflowDrafts(token: string) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "workflow.design");
    return { provider: workflowProviderConfig(), drafts: (state.workflowDrafts ?? []).filter((draft) => draft.ownerId === user.id) };
  });
}
const pendingWorkflowUsers = new Set<string>();
export async function generateWorkflowDraft(token: string, prompt: string, mode: "gemini" | "simulation" = "gemini") {
  const userId = await transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "workflow.design");
    if (prompt.trim().length < 20 || prompt.length > 2000) return fail(400, "Mô tả cần từ 20 đến 2000 ký tự.");
    if ((state.workflowDrafts ?? []).filter((draft) => draft.ownerId === user.id).length >= 50) return fail(400, "Dataset demo giới hạn 50 bản nháp mỗi tài khoản.");
    return user.id;
  });
  if (pendingWorkflowUsers.has(userId)) return fail(429, "Tài khoản đang tạo một bản nháp. Chờ hoàn tất trước khi thử lại.");
  pendingWorkflowUsers.add(userId);
  try {
    const generated = await generateWorkflow(prompt, mode);
    return await transaction((state) => {
    // Revalidate the current session and permission after waiting for the provider.
    const user = actor(state, token); requireCode(state, user, "workflow.design");
    const at = new Date().toISOString();
    const draft: WorkflowDraft = { id: randomUUID(), ownerId: user.id, prompt: prompt.trim(), ...generated, status: "draft", version: 1, createdAt: at, updatedAt: at };
    (state.workflowDrafts ??= []).unshift(draft);
    audit(state, user, "GENERATE_WORKFLOW_DEMO", draft.id, `Tạo bản nháp ${generated.mode}; không thực thi nghiệp vụ.`);
    return draft;
    });
  } finally { pendingWorkflowUsers.delete(userId); }
}
export async function saveWorkflowDraft(token: string, id: string, input: { workflow: unknown; expectedVersion: number; confirm: boolean }) {
  return transaction((state) => {
    const user = actor(state, token); requireCode(state, user, "workflow.design");
    const draft = state.workflowDrafts?.find((item) => item.id === id && item.ownerId === user.id);
    if (!draft) return fail(404, "Không tìm thấy bản nháp của bạn.");
    if (draft.version !== input.expectedVersion) return fail(409, "Bản nháp đã thay đổi. Mở lại bản lưu trước khi tiếp tục.");
    const errors = workflowErrors(input.workflow);
    if (errors.length) return fail(400, errors.join(" "));
    draft.workflow = workflowSchema.parse(input.workflow);
    draft.status = input.confirm ? "confirmed-demo" : "draft";
    draft.version++; draft.updatedAt = new Date().toISOString();
    audit(state, user, input.confirm ? "CONFIRM_WORKFLOW_DEMO" : "SAVE_WORKFLOW_DEMO", draft.id, "Lưu thiết kế demo riêng; không tạo dữ liệu HR.");
    return draft;
  });
}
