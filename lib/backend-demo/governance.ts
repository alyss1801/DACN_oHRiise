import { randomBytes, randomUUID, scryptSync } from "node:crypto";
import { z } from "zod";
import { accountFromEmployee, permissionCatalog } from "../../features/admin/iam/mock-data";
import { operationsFor } from "./operations";
import { actor, allowedCodes, audit, businessDate, DemoError, requireCode, scopeContains } from "./service";
import { transaction } from "./repository";
import type { DemoDatabase, StoredUser } from "./types";

const id = z.string().trim().min(1).max(120);
const short = z.string().trim().max(200);
const date = z.string().date();
const scope = z.object({ type: z.enum(["self", "team", "department", "branch", "company"]), target: id.optional() }).strict();
export const governanceSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create-review"), title: short.min(3), reviewerId: id, branch: short, department: short, dueDate: date }).strict(),
  z.object({ action: z.literal("review-item"), reviewId: id, itemId: id, decision: z.enum(["keep", "revoke"]), note: z.string().trim().max(1000) }).strict(),
  z.object({ action: z.literal("complete-review"), reviewId: id }).strict(),
  z.object({ action: z.literal("create-delegation"), fromId: id, toId: id, permissionCode: id, scope, startsAt: date, endsAt: date, reason: z.string().trim().min(10).max(1000), approverId: id }).strict(),
  z.object({ action: z.literal("decide-delegation"), id, status: z.enum(["approved", "rejected", "revoked"]) }).strict(),
]);

function view(state: DemoDatabase, user: StoredUser) {
  const admin = allowedCodes(state, user).includes("admin.permissions.assign");
  const accessReviews = (state.accessReviews ?? []).filter(item => admin || item.reviewerId === user.account.id);
  const temporaryDelegations = (state.delegations ?? []).filter(item => admin || [item.approverId, item.toId, item.fromId].includes(user.account.id));
  if (!admin && !accessReviews.length && !temporaryDelegations.length) throw new DemoError(403, "Không có tác vụ IAM được giao.");
  const ids = new Set([user.account.id, ...accessReviews.flatMap(item => item.items.map(entry => entry.accountId)), ...temporaryDelegations.flatMap(item => [item.fromId, item.toId, item.approverId])]);
  return {
    accessReviews, temporaryDelegations,
    accounts: state.users.filter(item => admin || ids.has(item.account.id)).map(item => ({ ...item.account, overrides: {}, activeSessions: 0, failedLogins: 0 })),
    templates: state.templates.filter(template => admin || accessReviews.some(item => item.items.some(entry => entry.templateId === template.id))),
    accountId: user.account.id,
  };
}

export async function readGovernance(token: string) {
  return transaction(state => view(state, actor(state, token)));
}

export async function runGovernance(token: string, command: z.infer<typeof governanceSchema>) {
  return transaction(state => {
    const user = actor(state, token);
    const today = businessDate();
    const reviews = state.accessReviews ??= [];
    const delegations = state.delegations ??= [];
    const getAccount = (id: string) => state.users.find(item => item.account.id === id && item.account.status === "active");
    let recordId: string;
    switch (command.action) {
      case "create-review": {
        requireCode(state, user, "admin.permissions.assign");
        if (!getAccount(command.reviewerId) || command.dueDate < today) throw new DemoError(422, "Người rà soát hoặc hạn xử lý không hợp lệ.");
        const items = state.users.filter(item => item.account.status === "active" && (!command.branch || item.account.branch === command.branch) && (!command.department || item.account.department === command.department))
          .flatMap(item => item.account.templateIds.filter(templateId => templateId !== "tpl-employee").map(templateId => ({ id: randomUUID(), accountId: item.account.id, templateId })));
        if (!items.length) throw new DemoError(422, "Phạm vi rà soát chưa có quyền.");
        recordId = `review-${randomUUID()}`;
        const { action: _action, ...payload } = command; void _action;
        reviews.unshift({ ...payload, id: recordId, items, status: "open", createdAt: today });
        break;
      }
      case "review-item":
      case "complete-review": {
        const current = reviews.find(item => item.id === command.reviewId && item.reviewerId === user.account.id);
        if (!current) throw new DemoError(403, "Chỉ người được giao mới xử lý đợt rà soát.");
        if (current.status !== "open") throw new DemoError(409, "Đợt rà soát đã kết thúc.");
        if (command.action === "review-item") {
          const item = current.items.find(item => item.id === command.itemId);
          if (!item) throw new DemoError(404, "Không tìm thấy mục rà soát.");
          Object.assign(item, { decision: command.decision, note: command.note });
        } else {
          if (current.items.some(item => !item.decision)) throw new DemoError(409, "Còn quyền chưa quyết định.");
          current.status = "completed";
        }
        recordId = current.id;
        break;
      }
      case "create-delegation": {
        requireCode(state, user, "admin.permissions.assign");
        const from = getAccount(command.fromId), to = getAccount(command.toId), approver = getAccount(command.approverId);
        const permission = permissionCatalog.find(item => item.code === command.permissionCode);
        if (!from || !to || !approver || new Set([from.id, to.id, approver.id]).size !== 3 || !permission || permission.protected || /^(admin\.|integration\.)/.test(permission.code)
          || !allowedCodes(state, from, false).includes(permission.code) || !scopeContains(from.account.scope, command.scope) || !scopeContains(command.scope, to.account.scope)) throw new DemoError(422, "Nguồn, người duyệt hoặc phạm vi ủy quyền không hợp lệ.");
        const duration = Date.parse(command.endsAt) - Date.parse(command.startsAt);
        if (command.startsAt < today || duration < 0 || duration > 30 * 86400000) throw new DemoError(422, "Ủy quyền tối đa 30 ngày.");
        if (delegations.some(item => item.toId === to.account.id && item.permissionCode === permission.code && ["pending", "approved"].includes(item.status) && item.startsAt <= command.endsAt && item.endsAt >= command.startsAt)) throw new DemoError(409, "Thời hạn ủy quyền bị trùng.");
        recordId = `delegation-${randomUUID()}`;
        const { action: _action, ...payload } = command; void _action;
        delegations.unshift({ ...payload, id: recordId, status: "pending", createdAt: today });
        break;
      }
      case "decide-delegation": {
        const current = delegations.find(item => item.id === command.id);
        const admin = allowedCodes(state, user).includes("admin.permissions.assign");
        if (!current || (command.status === "revoked" ? !admin && current.approverId !== user.account.id : current.approverId !== user.account.id)) throw new DemoError(403, "Tài khoản không xử lý được ủy quyền này.");
        if (current.status !== (command.status === "revoked" ? "approved" : "pending") || current.endsAt < today) throw new DemoError(409, "Ủy quyền đã đổi trạng thái hoặc hết hạn.");
        current.status = command.status; current.decidedAt = today;
        const recipient = state.users.find(item => item.account.id === current.toId);
        if (recipient) recipient.version++;
        recordId = current.id;
        break;
      }
    }
    audit(state, user, "IAM_GOVERNANCE", recordId, command.action);
    return { ...view(state, user), id: recordId };
  });
}

export async function provisionAccount(token: string, employeeId: string) {
  return transaction(state => {
    const admin = actor(state, token);
    requireCode(state, admin, "admin.accounts.manage");
    const { hr } = operationsFor(state);
    const person = hr.employees.find(item => item.id === employeeId && item.status !== "inactive");
    if (!person || state.users.some(item => item.employeeId === employeeId || item.email.toLowerCase() === person.email.toLowerCase())) throw new DemoError(409, "Không có hồ sơ đang làm hoặc tài khoản đã tồn tại.");
    const initialPassword = randomBytes(18).toString("base64url");
    const salt = randomBytes(16).toString("hex");
    const account = { ...accountFromEmployee(person, hr.employees, state.users.length + 1, "pending"), id: `account-${randomUUID()}`, templateIds: ["tpl-employee"], scope: { type: "self" as const } };
    const id = `staff-${randomUUID()}`;
    state.users.push({ id, account, employeeId, role: "employee", email: person.email, name: person.name, version: 1, salt, passwordHash: scryptSync(initialPassword, salt, 64).toString("hex") });
    audit(state, admin, "PROVISION_ACCOUNT", id, "Cấp tài khoản chờ kích hoạt.");
    return { id: account.id, initialPassword };
  });
}
