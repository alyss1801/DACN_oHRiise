"use client";

import { backendApi, useBackendIdentity } from "@/components/authenticated-application";
import { toast } from "sonner";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { accountFromEmployee, initialAccounts, initialAuditEvents, initialTemplates, permissionCatalog } from "./mock-data";
import { initialAccessReviews, initialTemporaryDelegations } from "./governance-mock-data";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { disableIsDue } from "@/features/hr/offboarding-model";
import { demoBusinessDate, demoBusinessNow } from "@/lib/demo-clock";
import { useSession } from "@/features/session/session-context";
import { clientCommandKey } from "@/lib/client-command-key";
import type { AccessReview, AccessTemplate, Account, AssignmentDraft, AuditEvent, EffectivePermission, PermissionOverride, ReviewDecision, TemporaryDelegation, TemplateDraft } from "./types";

type IamContextValue = {
  accounts: Account[];
  templates: AccessTemplate[];
  auditEvents: AuditEvent[];
  accessReviews: AccessReview[];
  temporaryDelegations: TemporaryDelegation[];
  accountId?: string;
  createAccessReview: (input: Omit<AccessReview, "id" | "createdAt" | "status">) => Promise<string | null>;
  decideReviewItem: (reviewId: string, itemId: string, decision: ReviewDecision, note: string) => Promise<boolean>;
  completeAccessReview: (reviewId: string) => Promise<boolean>;
  createDelegation: (input: Omit<TemporaryDelegation, "id" | "createdAt" | "status" | "decidedAt">) => Promise<string | null>;
  decideDelegation: (id: string, status: "approved" | "rejected" | "revoked") => Promise<boolean>;
  assignmentDraft: AssignmentDraft | null;
  templateDraft: TemplateDraft | null;
  hasUnsavedDraft: boolean;
  updateAccount: (id: string, patch: Partial<Account>) => Promise<boolean>;
  createAccount: (employeeId: string) => Promise<string | null>;
  completeOnboardingAccount: (caseId: string, note: string) => Promise<boolean>;
  completeOffboardingAccount: (caseId: string, note: string) => Promise<boolean>;
  resetIamDemo: () => void;
  startAssignment: (accountId: string) => void;
  updateAssignment: (patch: Partial<Pick<AssignmentDraft, "templateIds" | "overrides" | "scope">>) => void;
  discardAssignment: () => void;
  applyAssignment: () => Promise<boolean>;
  startTemplateDraft: (templateId?: string, clone?: boolean) => void;
  updateTemplateDraft: (patch: Partial<TemplateDraft>) => void;
  discardTemplateDraft: () => void;
  saveTemplateDraft: () => Promise<string | null>;
  cloneTemplate: (templateId: string) => Promise<string | null>;
  toggleTemplateStatus: (templateId: string) => void;
  effectivePermissions: (account: Account, draft?: AssignmentDraft | null) => EffectivePermission[];
};

const IamContext = createContext<IamContextValue | null>(null);
const storageKey = "ohriise-iam-demo-v1";
type IamSnapshot = { accounts: Account[]; templates: AccessTemplate[]; auditEvents: AuditEvent[] };
type GovernanceSnapshot = Omit<IamSnapshot, "auditEvents"> & { accessReviews: AccessReview[]; temporaryDelegations: TemporaryDelegation[]; accountId: string };
const legacyHrTemplates = new Set(["tpl-hr-head", "tpl-hr-branch"]);
function normalizeAccessSnapshot(accounts: Account[], templates: AccessTemplate[]) {
  const hrTemplate = templates.find((item) => item.id === "tpl-hr") ?? initialTemplates.find((item) => item.id === "tpl-hr")!;
  const migratedTemplates = [...templates.filter((item) => !legacyHrTemplates.has(item.id) && item.id !== "tpl-hr").map((item) => ["tpl-team-lead", "tpl-system-admin"].includes(item.id) && item.version === 1 ? initialTemplates.find((seed) => seed.id === item.id) ?? item : item), hrTemplate];
  const migratedAccounts = accounts.map((account) => ({ ...account, templateIds: [...new Set(account.templateIds.map((id) => legacyHrTemplates.has(id) ? "tpl-hr" : id))] }));
  for (const seed of initialAccounts.filter((item) => item.employeeId === "OH-0001")) if (!migratedAccounts.some((item) => item.employeeId === seed.employeeId)) migratedAccounts.push(seed);
  return { accounts: migratedAccounts, templates: migratedTemplates };
}

export function IamProvider({ children }: { children: React.ReactNode }) {
  const { session, can } = useSession();
  const identity = useBackendIdentity();
  const { employees, cases, completeAccountOnboarding, completeAccountOffboarding } = useHrDemo();
  const [accounts, setAccounts] = useState<Account[]>(identity ? [] : initialAccounts);
  const [templates, setTemplates] = useState<AccessTemplate[]>(identity ? [] : initialTemplates);
  const [auditEvents, setAuditEvents] = useState(identity ? [] : initialAuditEvents);
  const [accessReviews, setAccessReviews] = useState(identity ? [] : initialAccessReviews);
  const [temporaryDelegations, setTemporaryDelegations] = useState(identity ? [] : initialTemporaryDelegations);
  const [accountId, setAccountId] = useState<string>();
  const [assignmentDraft, setAssignmentDraft] = useState<AssignmentDraft | null>(null);
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const admin = identity?.user.allowedCodes.includes("admin.permissions.assign");
  const hasGovernance = admin || identity?.user.governance?.reviews || identity?.user.governance?.delegations;
  const applyGovernance = useCallback((data: GovernanceSnapshot) => {
    setAccountId(data.accountId);
    setAccessReviews(data.accessReviews);
    setTemporaryDelegations(data.temporaryDelegations);
    if (!admin) { setAccounts(data.accounts); setTemplates(data.templates); }
  }, [admin]);
  const loadServer = useCallback(async () => {
    if (!hasGovernance) return;
    const [governance, full] = await Promise.all([
      backendApi<GovernanceSnapshot>("iam/governance"),
      admin ? backendApi<IamSnapshot>("iam/full") : undefined,
    ]);
    applyGovernance(governance);
    if (full) { setAccounts(full.accounts); setTemplates(full.templates); setAuditEvents(full.auditEvents); }
  }, [admin, applyGovernance, hasGovernance]);
  const changeGovernance = useCallback(async (body: object) => {
    try {
      const result = await backendApi<GovernanceSnapshot & { id: string }>("iam/governance", body);
      applyGovernance(result);
      window.dispatchEvent(new Event("ohriise-permissions-changed"));
      return result.id;
    } catch (cause) { toast.error((cause as Error).message); return null; }
  }, [applyGovernance]);
  useEffect(() => { if (!identity) return; const timer = setInterval(() => { void loadServer().catch(() => {}); }, 2500); const initial = setTimeout(() => { void loadServer().catch((error) => toast.error(error.message)); }, 0); return () => { clearTimeout(initial); clearInterval(timer); }; }, [identity, loadServer]);
  useEffect(() => {
    if (identity) return;
    try {
      const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
      if (parsed?.version === 1 && Array.isArray(parsed.accounts) && parsed.accounts.every((item: Account) => item.employeeId) && Array.isArray(parsed.templates)) {
        const normalized = normalizeAccessSnapshot(parsed.accounts, parsed.templates);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore browser-only demo state after hydration.
        setAccounts(normalized.accounts); setTemplates(normalized.templates);
        if (Array.isArray(parsed.auditEvents)) setAuditEvents(parsed.auditEvents);
        if (Array.isArray(parsed.accessReviews)) setAccessReviews(parsed.accessReviews);
        if (Array.isArray(parsed.temporaryDelegations)) setTemporaryDelegations(parsed.temporaryDelegations);
      }
    } catch { /* Preserve the canonical seed if the local snapshot is invalid. */ }
    setHydrated(true);
  }, [identity]);
  useEffect(() => {
    if (hydrated && !identity) window.localStorage.setItem(storageKey, JSON.stringify({ version: 1, accounts, templates, auditEvents, accessReviews, temporaryDelegations }));
  }, [hydrated, accounts, templates, auditEvents, accessReviews, temporaryDelegations, identity]);
  useEffect(() => {
    if (identity) return;
    const sync = (event: StorageEvent) => {
      if (event.key !== storageKey || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue);
        if (parsed?.version !== 1 || !Array.isArray(parsed.accounts) || !parsed.accounts.every((item: Account) => item.employeeId) || !Array.isArray(parsed.templates)) return;
        const normalized = normalizeAccessSnapshot(parsed.accounts, parsed.templates);
        setAccounts(normalized.accounts); setTemplates(normalized.templates);
        if (Array.isArray(parsed.auditEvents)) setAuditEvents(parsed.auditEvents);
        if (Array.isArray(parsed.accessReviews)) setAccessReviews(parsed.accessReviews);
        if (Array.isArray(parsed.temporaryDelegations)) setTemporaryDelegations(parsed.temporaryDelegations);
      } catch { /* Keep the last valid demo snapshot. */ }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [identity]);
  const resetIamDemo = useCallback(() => {
    if (identity) { toast.info("Không đặt lại tài khoản hoặc quyền backend từ nút reset dữ liệu mẫu."); return; }
    setAccounts(initialAccounts); setTemplates(initialTemplates); setAuditEvents(initialAuditEvents);
    setAccessReviews(initialAccessReviews); setTemporaryDelegations(initialTemporaryDelegations);
    setAssignmentDraft(null); setTemplateDraft(null);
  }, [identity]);
  const visibleAccounts = useMemo(() => identity ? accounts : accounts.map((account) => {
    const person = employees.find((item) => item.id === account.employeeId);
    return person ? { ...account, name: person.name, initials: person.initials, email: person.email, employeeCode: person.id, branch: person.branch, department: person.department, position: person.position, employmentType: person.employmentType, startDate: person.startDate, manager: employees.find((item) => item.id === person.managerId)?.name ?? "Chưa gán", team: person.primaryTeamId ?? "—" } : account;
  }), [accounts, employees, identity]);

  const createAccessReview = useCallback(async (input: Omit<AccessReview, "id" | "createdAt" | "status">) => {
    if (identity) {
      const { title, reviewerId, branch, department, dueDate } = input;
      return changeGovernance({ action: "create-review", title, reviewerId, branch, department, dueDate });
    }
    const id = `review-${crypto.randomUUID()}`;
    setAccessReviews((current) => [{ ...input, id, createdAt: demoBusinessDate(), status: "open" }, ...current]);
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, actor: "Quản trị viên (demo)", action: "Tạo đợt rà soát truy cập", timestamp: new Date().toLocaleString("vi-VN"), previousValue: "—", newValue: input.title }, ...current]);
    return id;
  }, [identity, changeGovernance]);

  const decideReviewItem = useCallback(async (reviewId: string, itemId: string, decision: ReviewDecision, note: string) => {
    if (identity) return Boolean(await changeGovernance({ action: "review-item", reviewId, itemId, decision, note }));
    setAccessReviews((current) => current.map((review) => review.id === reviewId && review.status === "open" ? { ...review, items: review.items.map((item) => item.id === itemId ? { ...item, decision, note: note.trim() } : item) } : review));
    return true;
  }, [identity, changeGovernance]);

  const completeAccessReview = useCallback(async (reviewId: string) => {
    if (identity) return Boolean(await changeGovernance({ action: "complete-review", reviewId }));
    const review = accessReviews.find((item) => item.id === reviewId);
    if (!review || review.status !== "open" || review.items.some((item) => !item.decision)) return false;
    setAccessReviews((current) => current.map((item) => item.id === reviewId ? { ...item, status: "completed" } : item));
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, actor: "Quản trị viên (demo)", action: "Hoàn tất rà soát truy cập", timestamp: new Date().toLocaleString("vi-VN"), previousValue: "Đang rà soát", newValue: `${review.title} · ${review.items.filter((item) => item.decision === "revoke").length} đề xuất thu hồi` }, ...current]);
    return true;
  }, [accessReviews, identity, changeGovernance]);

  const createDelegation = useCallback(async (input: Omit<TemporaryDelegation, "id" | "createdAt" | "status" | "decidedAt">) => {
    if (identity) return changeGovernance({ ...input, action: "create-delegation" });
    const id = `delegation-${crypto.randomUUID()}`;
    setTemporaryDelegations((current) => [{ ...input, id, status: "pending", createdAt: demoBusinessDate() }, ...current]);
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, delegationId: id, accountId: input.toId, actor: "Quản trị viên (demo)", action: "Tạo yêu cầu ủy quyền", timestamp: new Date().toLocaleString("vi-VN"), previousValue: "—", newValue: input.permissionCode }, ...current]);
    return id;
  }, [identity, changeGovernance]);

  const decideDelegation = useCallback(async (id: string, status: "approved" | "rejected" | "revoked") => {
    if (identity) return Boolean(await changeGovernance({ action: "decide-delegation", id, status }));
    const target = temporaryDelegations.find((item) => item.id === id);
    if (!target || (status === "revoked" ? target.status !== "approved" : target.status !== "pending")) return false;
    setTemporaryDelegations((current) => current.map((item) => item.id === id ? { ...item, status, decidedAt: demoBusinessDate() } : item));
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, delegationId: id, accountId: target.toId, actor: "Quản trị viên (demo)", action: status === "approved" ? "Phê duyệt ủy quyền" : status === "rejected" ? "Từ chối ủy quyền" : "Thu hồi ủy quyền", timestamp: new Date().toLocaleString("vi-VN"), previousValue: target.status, newValue: status }, ...current]);
    return true;
  }, [temporaryDelegations, identity, changeGovernance]);

  const updateAccount = useCallback(async (id: string, patch: Partial<Account>) => {
    if (identity) { try { const target = accounts.find((item) => item.id === id); if (!target || !patch.status) return false; await backendApi("iam/account-status", { accountId: id, status: patch.status, expectedVersion: target.serverVersion }); await loadServer(); window.dispatchEvent(new Event("ohriise-permissions-changed")); return true; } catch (cause) { toast.error((cause as Error).message); return false; } }
    const currentAccount = accounts.find((item) => item.id === id);
    if (!currentAccount || !can("accounts", "edit")) return false;
    if (patch.status === "inactive" && cases.some((item) => item.kind === "offboarding" && item.employeeId === currentAccount.employeeId && !item.completedAt && !item.cancelledAt)) return false; // Use the Admin account task so HR and IAM agree.
    if (patch.status === "active" && cases.some((item) => item.kind === "onboarding" && item.employeeId === currentAccount.employeeId && !item.completedAt && !item.cancelledAt && item.tasks.some((task) => task.id === "account" && !task.doneAt))) return false;
    if (patch.status && patch.status !== "inactive" && employees.some((item) => item.id === currentAccount.employeeId && item.status === "inactive")) return false;
    setAccounts((current) => current.map((account) => account.id === id ? { ...account, ...patch } : account));
    if (patch.status && patch.status !== currentAccount.status) setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, accountId: id, actor: session.label, action: "Đổi trạng thái tài khoản demo", timestamp: demoBusinessNow().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), previousValue: currentAccount.status, newValue: patch.status! }, ...current]);
    return true;
  }, [accounts, can, cases, employees, session.label, identity, loadServer]);

  const runAccountTask = useCallback(async (action: string, args: string[]) => {
    try {
      await backendApi("hr/command", { key: clientCommandKey(), action, args });
      void loadServer().catch(() => {});
      return true;
    } catch (cause) { toast.error((cause as Error).message); return false; }
  }, [loadServer]);

  const completeOffboardingAccount = useCallback(async (caseId: string, note: string) => {
    if (identity) return runAccountTask("completeAccountOffboarding", [caseId, note]);
    if (!can("accounts", "edit")) return false;
    const currentCase = cases.find((item) => item.id === caseId && item.kind === "offboarding" && !item.completedAt && !item.cancelledAt);
    const account = accounts.find((item) => item.employeeId === currentCase?.employeeId);
    if (!currentCase || !account || account.status === "inactive" || !disableIsDue(currentCase, demoBusinessNow().toISOString()) || currentCase.tasks.some((task) => task.id !== "account" && !task.doneAt) || note.trim().length < 8) return false;
    if (!completeAccountOffboarding(caseId, note)) return false;
    setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, status: "inactive", activeSessions: 0 } : item));
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, accountId: account.id, actor: session.label, action: "Vô hiệu hóa theo offboarding", timestamp: demoBusinessNow().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), previousValue: account.status, newValue: `inactive · ${caseId} · ${note.trim()}` }, ...current]);
    return true;
  }, [accounts, can, cases, completeAccountOffboarding, session.label, identity, runAccountTask]);

  const completeOnboardingAccount = useCallback(async (caseId: string, note: string) => {
    if (!can("accounts", "edit") || note.trim().length < 8) return false;
    const selected = cases.find((item) => item.id === caseId && item.kind === "onboarding" && !item.completedAt && !item.cancelledAt && item.tasks.some((task) => task.id === "account" && !task.doneAt));
    const person = employees.find((item) => item.id === selected?.employeeId);
    const account = accounts.find((item) => item.employeeId === selected?.employeeId);
    if (!selected || !person || person.status === "inactive" || !account || !["pending", "active"].includes(account.status)) return false;
    if (identity) return runAccountTask("completeAccountOnboarding", [caseId, account.id, note]);
    if (!completeAccountOnboarding(caseId, account.id, note)) return false;
    setAccounts((current) => current.map((item) => item.id === account.id ? { ...item, status: "active" } : item));
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, accountId: account.id, actor: session.label, action: "Kích hoạt theo onboarding", timestamp: demoBusinessNow().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), previousValue: account.status, newValue: `active · ${caseId} · ${note.trim()}` }, ...current]);
    return true;
  }, [accounts, can, cases, completeAccountOnboarding, employees, session.label, identity, runAccountTask]);

  const createAccount = useCallback(async (employeeId: string) => {
    if (identity) {
      try {
        const result = await backendApi<{ id: string; initialPassword: string }>("iam/provision", { employeeId });
        const copy = { label: "Sao chép", onClick: () => void navigator.clipboard?.writeText(result.initialPassword).catch(() => {}) };
        toast.info("Mật khẩu khởi tạo", { description: result.initialPassword, duration: Infinity, closeButton: true, action: copy });
        await loadServer();
        return result.id;
      } catch (cause) { toast.error((cause as Error).message); return null; }
    }
    if (!can("accounts", "create")) return null;
    const person = employees.find((item) => item.id === employeeId);
    if (!person || person.status === "inactive" || accounts.some((item) => item.employeeId === employeeId)) return null;
    const id = `user-${crypto.randomUUID()}`;
    const next = { ...accountFromEmployee(person, employees, accounts.length + 1), id };
    setAccounts((current) => [...current, next]);
    setTemplates((current) => current.map((template) => template.id === "tpl-employee" ? { ...template, usageCount: template.usageCount + 1 } : template));
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, accountId: id, actor: "System Admin · demo", action: "Tạo tài khoản", timestamp: new Date().toLocaleString("vi-VN"), previousValue: "—", newValue: "Chờ kích hoạt" }, ...current]);
    return id;
  }, [accounts, can, employees, identity, loadServer]);

  const startAssignment = useCallback((accountId: string) => {
    const account = accounts.find((item) => item.id === accountId);
    if (!account) return;
    setAssignmentDraft({
      accountId,
      expectedVersion: account.serverVersion,
      templateIds: [...account.templateIds],
      overrides: { ...account.overrides },
      scope: { ...account.scope },
      baselineTemplateIds: [...account.templateIds],
      baselineOverrides: { ...account.overrides },
      baselineScope: { ...account.scope },
    });
  }, [accounts]);

  const updateAssignment = useCallback((patch: Partial<Pick<AssignmentDraft, "templateIds" | "overrides" | "scope">>) => {
    setAssignmentDraft((current) => current ? { ...current, ...patch } : current);
  }, []);

  const discardAssignment = useCallback(() => setAssignmentDraft(null), []);

  const applyAssignment = useCallback(async () => {
    if (identity) {
      if (!assignmentDraft) return false;
      try { await backendApi("iam/assignment", { accountId: assignmentDraft.accountId, expectedVersion: assignmentDraft.expectedVersion, templateIds: assignmentDraft.templateIds, overrides: assignmentDraft.overrides, scope: assignmentDraft.scope }); await loadServer(); setAssignmentDraft(null); window.dispatchEvent(new Event("ohriise-permissions-changed")); return true; }
      catch (cause) { toast.error((cause as Error).message); return false; }
    }
    setAssignmentDraft((draft) => {
      if (!draft) return null;
      const account = accounts.find((item) => item.id === draft.accountId);
      if (!account) return null;
      setAccounts((current) => current.map((item) => item.id === draft.accountId ? { ...item, templateIds: [...draft.templateIds], overrides: { ...draft.overrides }, scope: { ...draft.scope } } : item));
      setTemplates((current) => current.map((template) => {
        const wasAssigned = account.templateIds.includes(template.id);
        const isAssigned = draft.templateIds.includes(template.id);
        if (wasAssigned === isAssigned) return template;
        return { ...template, usageCount: Math.max(0, template.usageCount + (isAssigned ? 1 : -1)) };
      }));
      const oldTemplates = account.templateIds.join(", ");
      const newTemplates = draft.templateIds.join(", ");
      setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, accountId: account.id, actor: session.label, action: "Cập nhật phân quyền", timestamp: demoBusinessNow().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), previousValue: `${oldTemplates} · ${account.scope.type}`, newValue: `${newTemplates} · ${draft.scope.type}` }, ...current]);
      return null;
    });
    return true;
  }, [accounts, session.label, identity, assignmentDraft, loadServer]);

  const startTemplateDraft = useCallback((templateId?: string, clone = false) => {
    const source = templates.find((item) => item.id === templateId);
    if (!source) {
      setTemplateDraft({ name: "", code: "", description: "", type: "custom", status: "active", permissionCodes: [], lockedCodes: [], scopeCompatibility: ["self"] });
      return;
    }
    setTemplateDraft({
      id: clone ? undefined : source.id,
      sourceId: clone ? source.id : undefined,
      name: clone ? `${source.name} — Bản sao` : source.name,
      code: clone ? `${source.code}_COPY` : source.code,
      description: source.description,
      type: clone ? "custom" : source.type,
      status: source.status,
      permissionCodes: [...source.permissionCodes],
      lockedCodes: [...source.lockedCodes],
      scopeCompatibility: [...source.scopeCompatibility],
    });
  }, [templates]);

  const updateTemplateDraft = useCallback((patch: Partial<TemplateDraft>) => setTemplateDraft((current) => current ? { ...current, ...patch } : current), []);
  const discardTemplateDraft = useCallback(() => setTemplateDraft(null), []);

  const saveTemplateDraft = useCallback(async () => {
    if (!templateDraft || !templateDraft.name.trim() || !templateDraft.code.trim()) return null;
    const existing = templateDraft.id ? templates.find((item) => item.id === templateDraft.id) : undefined;
    const id = existing?.id ?? `tpl-${templateDraft.code.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString(36)}`;
    const next: AccessTemplate = {
      id,
      name: templateDraft.name.trim(),
      code: templateDraft.code.trim().toUpperCase(),
      description: templateDraft.description.trim(),
      type: templateDraft.type,
      status: templateDraft.status,
      permissionCodes: [...templateDraft.permissionCodes],
      lockedCodes: [...templateDraft.lockedCodes],
      scopeCompatibility: [...templateDraft.scopeCompatibility],
      updatedAt: demoBusinessDate(),
      version: (existing?.version ?? 0) + 1,
      usageCount: existing?.usageCount ?? 0,
    };
    if (identity) { try { const { updatedAt, usageCount, version, ...payload } = next; void updatedAt; void usageCount; void version; await backendApi("iam/template", { ...payload, expectedVersion: existing?.version ?? 0 }); await loadServer(); setTemplateDraft(null); window.dispatchEvent(new Event("ohriise-permissions-changed")); return id; } catch (cause) { toast.error((cause as Error).message); return null; } }
    setTemplates((current) => existing ? current.map((item) => item.id === id ? next : item) : [...current, next]);
    setAuditEvents((current) => [{ id: `audit-${crypto.randomUUID()}`, templateId: id, actor: session.label, action: existing ? "Cập nhật mẫu quyền" : "Tạo mẫu quyền", timestamp: demoBusinessNow().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }), previousValue: existing ? `Phiên bản ${existing.version}` : "—", newValue: `Phiên bản ${next.version}` }, ...current]);
    setTemplateDraft(null);
    return id;
  }, [session.label, templateDraft, templates, identity, loadServer]);

  const cloneTemplate = useCallback(async (templateId: string) => {
    const source = templates.find((item) => item.id === templateId);
    if (!source) return null;
    const id = `tpl-copy-${Date.now().toString(36)}`;
    if (identity) { try { const { updatedAt, usageCount, version, ...payload } = source; void updatedAt; void usageCount; void version; await backendApi("iam/template", { ...payload, id, name: `${source.name} — Bản sao`, code: `${source.code}_COPY_${Date.now().toString(36)}`, type: "custom", lockedCodes: [], expectedVersion: 0 }); await loadServer(); return id; } catch (cause) { toast.error((cause as Error).message); return null; } }
    setTemplates((current) => [...current, { ...source, id, name: `${source.name} — Bản sao`, code: `${source.code}_COPY`, type: "custom", lockedCodes: [], usageCount: 0, version: 1, updatedAt: demoBusinessDate() }]);
    return id;
  }, [templates, identity, loadServer]);

  const toggleTemplateStatus = useCallback((templateId: string) => {
    if (identity) { const source = templates.find((item) => item.id === templateId); if (!source || source.type !== "custom") return; const { updatedAt, usageCount, version, ...payload } = source; void updatedAt; void usageCount; void backendApi("iam/template", { ...payload, status: source.status === "active" ? "inactive" : "active", expectedVersion: version }).then(loadServer).catch((cause) => toast.error(cause.message)); return; }
    setTemplates((current) => current.map((item) => item.id === templateId && item.type === "custom" ? { ...item, status: item.status === "active" ? "inactive" : "active", updatedAt: demoBusinessDate() } : item));
  }, [identity, templates, loadServer]);

  const effectivePermissions = useCallback((account: Account, draft?: AssignmentDraft | null) => {
    const templateIds = draft?.accountId === account.id ? draft.templateIds : account.templateIds;
    const overrides = draft?.accountId === account.id ? draft.overrides : account.overrides;
    return permissionCatalog.map((permission) => {
      const sources = templates.filter((template) => template.status === "active" && templateIds.includes(template.id) && template.permissionCodes.includes(permission.code)).map((template) => template.name);
      const override: PermissionOverride = overrides[permission.code] ?? "inherit";
      const protectedGrant = permission.protected === true && sources.length > 0;
      const allowed = protectedGrant || override === "allow" || (override !== "deny" && sources.length > 0);
      return { code: permission.code, allowed, sources, override, protected: protectedGrant };
    });
  }, [templates]);

  const hasUnsavedDraft = useMemo(() => {
    if (templateDraft) {
      const existing = templateDraft.id ? templates.find((item) => item.id === templateDraft.id) : undefined;
      if (!existing) return Boolean(templateDraft.name || templateDraft.code || templateDraft.description || templateDraft.permissionCodes.length);
      return JSON.stringify({ name: templateDraft.name, code: templateDraft.code, description: templateDraft.description, type: templateDraft.type, status: templateDraft.status, permissionCodes: templateDraft.permissionCodes, lockedCodes: templateDraft.lockedCodes, scopeCompatibility: templateDraft.scopeCompatibility }) !== JSON.stringify({ name: existing.name, code: existing.code, description: existing.description, type: existing.type, status: existing.status, permissionCodes: existing.permissionCodes, lockedCodes: existing.lockedCodes, scopeCompatibility: existing.scopeCompatibility });
    }
    if (!assignmentDraft) return false;
    return JSON.stringify({ t: assignmentDraft.templateIds, o: assignmentDraft.overrides, s: assignmentDraft.scope }) !== JSON.stringify({ t: assignmentDraft.baselineTemplateIds, o: assignmentDraft.baselineOverrides, s: assignmentDraft.baselineScope });
  }, [assignmentDraft, templateDraft, templates]);

  const value = useMemo<IamContextValue>(() => ({ accounts: visibleAccounts, templates, auditEvents, accessReviews, temporaryDelegations, accountId, createAccessReview, decideReviewItem, completeAccessReview, createDelegation, decideDelegation, assignmentDraft, templateDraft, hasUnsavedDraft, updateAccount, createAccount, completeOnboardingAccount, completeOffboardingAccount, resetIamDemo, startAssignment, updateAssignment, discardAssignment, applyAssignment, startTemplateDraft, updateTemplateDraft, discardTemplateDraft, saveTemplateDraft, cloneTemplate, toggleTemplateStatus, effectivePermissions }), [visibleAccounts, templates, auditEvents, accessReviews, temporaryDelegations, accountId, createAccessReview, decideReviewItem, completeAccessReview, createDelegation, decideDelegation, assignmentDraft, templateDraft, hasUnsavedDraft, updateAccount, createAccount, completeOnboardingAccount, completeOffboardingAccount, resetIamDemo, startAssignment, updateAssignment, discardAssignment, applyAssignment, startTemplateDraft, updateTemplateDraft, discardTemplateDraft, saveTemplateDraft, cloneTemplate, toggleTemplateStatus, effectivePermissions]);
  return <IamContext.Provider value={value}>{children}</IamContext.Provider>;
}

export function useIam() {
  const context = useContext(IamContext);
  if (!context) throw new Error("useIam must be used inside IamProvider");
  return context;
}
