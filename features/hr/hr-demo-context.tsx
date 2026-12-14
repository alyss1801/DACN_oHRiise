"use client";

import { backendApi, useBackendIdentity } from "@/components/authenticated-application";
import { clientCommandKey } from "@/lib/client-command-key";
import { toast } from "sonner";
import { hrActions, type HrActionName, type HrActions } from "./hr-actions";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import { hrToday, initialHrState } from "./hr-demo-data";
import type { HrCandidate, HrCase, HrContract, HrEmployee, HrPolicy, HrRequisition, HrState, PunchMethod, TimesheetSnapshot } from "./hr-demo-data";
import type { OrganizationCommand } from "./organization-model";
import type { EffectiveSession } from "@/lib/authorization/types";
import { normalizeAssetHandovers } from "./asset-model";
import type { AssetCommand, AssetResult } from "./asset-model";
import { normalizeAttendanceSnapshot } from "./attendance-model";
import type { AttendanceCommand, AttendanceConfirmationCommand, AttendanceConfirmationResult, AttendanceExplanationResult, AttendanceResult } from "./attendance-model";
import { demoBusinessDate, demoBusinessNow } from "@/lib/demo-clock";
import type { OffboardingDetails } from "./offboarding-model";
import { useWfhDemo } from "@/features/wfh/wfh-demo-context";
import { useDemoData } from "@/features/demo/demo-data-context";
import { useSession } from "@/features/session/session-context";
import type { ProbationResult } from "./probation-model";
import type { ProbationAssessment } from "./probation-template";

type HrContextValue = HrState & {
  createEmployee: (input: Omit<HrEmployee, "id" | "initials">) => Promise<string | null>;
  updateEmployee: (id: string, patch: Partial<Pick<HrEmployee, "name" | "email" | "employmentType" | "startDate" | "status" | "phone" | "address">>) => void;
  createContract: (input: Omit<HrContract, "id" | "version">) => string;
  markContractSigned: (id: string, evidence: string) => boolean;
  verifyContract: (id: string, actor: string, evidence: string) => boolean;
  applyAssetAction: (command: AssetCommand) => AssetResult;
  resolveAttendance: (command: AttendanceCommand) => AttendanceResult;
  punchAttendance: (kind: "check-in" | "check-out", method?: PunchMethod) => { ok: true } | { ok: false; error: string };
  confirmAttendance: (command: AttendanceConfirmationCommand) => AttendanceConfirmationResult;
  submitAttendanceExplanation: (attendanceId: string, expectedVersion: number, text: string) => AttendanceExplanationResult;
  reviewAttendanceExplanation: (explanationId: string, decision: "confirmed" | "rejected", reason: string) => AttendanceExplanationResult;
  assignProbation: (employeeId: string, dueAt: string, templateId?: string) => ProbationResult;
  saveProbationDraft: (reviewId: string, expectedVersion: number, assessment: ProbationAssessment) => ProbationResult;
  evaluateProbation: (reviewId: string, expectedVersion: number, outcome: "pass" | "fail", evidence: string, assessment?: ProbationAssessment) => ProbationResult;
  decideProbation: (reviewId: string, expectedVersion: number, decision: "activate" | "offboard", reason: string) => ProbationResult;
  openPeriod: (id: string) => boolean;
  closePeriod: (id: string, actor: string, leaveDates: TimesheetSnapshot["leaveDates"]) => boolean;
  reopenPeriod: (id: string, reason: string) => boolean;
  recordExport: (period: string, branch: string, count: number, snapshotVersion: number) => string | null;
  adjustLeave: (employeeId: string, days: number, reason: string) => void;
  createCase: (employeeId: string, kind: HrCase["kind"], details?: OffboardingDetails) => Promise<string | null>;
  changeOffboarding: (caseId: string, action: "cancel" | "reschedule", reason: string, details?: OffboardingDetails) => boolean;
  completeCaseTask: (caseId: string, taskId: string, note: string) => boolean;
  completeAccountOnboarding: (caseId: string, accountId: string, note: string) => boolean;
  completeAccountOffboarding: (caseId: string, note: string) => boolean;
  savePolicyDraft: (input: Pick<HrPolicy, "group" | "name" | "value" | "scope" | "effectiveAt">) => string;
  publishPolicy: (id: string) => void;
  createRequisition: (input: Omit<HrRequisition, "id" | "createdAt" | "status">) => string;
  createCandidate: (input: Omit<HrCandidate, "id" | "updatedAt" | "stage" | "note">) => string;
  updateCandidate: (id: string, patch: Partial<Pick<HrCandidate, "stage" | "note">>) => void;
  convertCandidate: (id: string) => Promise<string | null>;
  updateOrganization: (command: OrganizationCommand, session: EffectiveSession) => { ok: true; id: string } | { ok: false; error: string };
  resetHrDemo: () => void;
};

const key = "ohriise-hr-demo-v3";
const HrContext = createContext<HrContextValue | null>(null);

export function HrDemoProvider({ children }: { children: React.ReactNode }) {
  const { store: wfhStore } = useWfhDemo();
  const { requests: businessRequests } = useDemoData();
  const { session } = useSession();
  const backendUser = useBackendIdentity()?.user;
  const [data, setData] = useState<HrState>(() => {
    if (backendUser || typeof window === "undefined") return initialHrState;
    try {
      const stored = window.localStorage.getItem(key);
      if (stored) {
        const parsed: HrState = JSON.parse(stored);
        if (Array.isArray(parsed.employees) && Array.isArray(parsed.attendance) && Array.isArray(parsed.contracts) && Array.isArray(parsed.assets)) {
          const legacy = !parsed.organization?.departments || !parsed.organization?.teams || !parsed.organization?.changes;
          if (!legacy) return normalizeHrSnapshot(parsed);
          const departments = [...initialHrState.organization.departments];
          for (const person of parsed.employees) {
            if (!departments.some((item) => item.name === person.department && item.branch === person.branch)) {
              departments.push({ id: `DEPT-MIG-${departments.length + 1}`, code: `MIG-${departments.length + 1}`, name: person.department, branch: person.branch, description: "Đơn vị từ dữ liệu demo trước đây.", status: "active", effectiveAt: hrToday() });
            }
          }
          return normalizeHrSnapshot({ ...parsed, employees: parsed.employees.map((item) => ({ ...item, primaryTeamId: item.primaryTeamId ?? initialHrState.employees.find((seed) => seed.id === item.id)?.primaryTeamId })), organization: { ...initialHrState.organization, departments } });
        }
      }
    } catch { /* Ignore an invalid previous demo snapshot. */ }
    return initialHrState;
  });
  const assetState = useRef(data);
  useEffect(() => { assetState.current = data; }, [data]);
  useEffect(() => { if (!backendUser) window.localStorage.setItem(key, JSON.stringify(data)); }, [data, backendUser]);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== key || !event.newValue) return;
      try {
        const parsed = normalizeHrSnapshot(JSON.parse(event.newValue) as HrState);
        if (Array.isArray(parsed.employees) && Array.isArray(parsed.contracts)) setData((current) => JSON.stringify(current) === JSON.stringify(parsed) ? current : parsed);
      } catch { /* Preserve the current valid snapshot. */ }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  const identity = useBackendIdentity();
  const connected = Boolean(identity);
  const [loaded, setLoaded] = useState(!connected);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const pending = useRef(0);
  const sequence = useRef(0);
  const active = useRef(false);
  const commit = (next: HrState) => { assetState.current = next; setData(next); };

  useEffect(() => {
    if (!connected) return;
    active.current = true;
    async function refresh() {
      if (pending.current) return;
      const ticket = ++sequence.current;
      try {
        const snapshot = await backendApi<HrState>("hr");
        if (active.current && !pending.current && sequence.current === ticket) {
          assetState.current = snapshot;
          setData(snapshot);
          setLoaded(true);
        }
      } catch { /* Leave the last confirmed state visible during a retry. */ }
    }
    const initial = window.setTimeout(refresh, 0);
    const timer = window.setInterval(refresh, 4000);
    window.addEventListener("focus", refresh);
    const invalidate = () => { active.current = false; sequence.current++; };
    return () => { invalidate(); window.clearTimeout(initial); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [connected, identity?.user.id]);

  function execute<K extends HrActionName>(action: K, ...args: Parameters<HrActions[K]>): ReturnType<HrActions[K]> {
    const key = clientCommandKey();
    const original = assetState.current;
    const actions = hrActions(original, { session, id: key.toUpperCase(), now: demoBusinessNow(), businessDate: demoBusinessDate(), businessRequests, wfhStore });
    const perform = actions[action] as unknown as (...args: Parameters<HrActions[K]>) => ReturnType<HrActions[K]>;
    const result = perform(...args);
    const next = actions.getState();
    if (next === original) return result;
    if (connected && !loaded) {
      toast.error("Chưa đồng bộ dữ liệu nhân sự. Thử lại sau ít giây.");
      if (typeof result === "string" || result === null) return null as ReturnType<HrActions[K]>;
      if (typeof result === "boolean") return false as ReturnType<HrActions[K]>;
      if (result && typeof result === "object") return { ok: false, error: "Chưa đồng bộ dữ liệu." } as ReturnType<HrActions[K]>;
      return result;
    }
    commit(next);
    if (!connected) return result;
    sequence.current++;
    pending.current++;
    const wireArgs: unknown[] = [...args];
    while (wireArgs.at(-1) === undefined) wireArgs.pop();
    if (action === "closePeriod") wireArgs.splice(1);
    if (action === "updateOrganization") wireArgs.splice(1);
    queue.current = queue.current.then(async () => {
      try {
        const confirmed = await backendApi<{ state: HrState; id?: string }>("hr/command", { action, key, args: wireArgs });
        if (active.current && pending.current === 1) commit(confirmed.state);
      } catch (cause) {
        if (active.current) {
          toast.error((cause as Error).message);
          try { const current = await backendApi<HrState>("hr"); if (active.current && pending.current === 1) commit(current); } catch { /* The next refresh retries. */ }
        }
      } finally { pending.current--; }
    });
    return result;
  }
  function resetHrDemo() { if (!connected) commit(initialHrState); }

  async function executeForId<K extends "createEmployee" | "createCase" | "convertCandidate">(action: K, ...args: Parameters<HrActions[K]>): Promise<string | null> {
    if (!connected) return execute(action, ...args);
    sequence.current++;
    pending.current++;
    const wireArgs = [...args] as unknown[];
    while (wireArgs.at(-1) === undefined) wireArgs.pop();
    const request = queue.current.then(async () => {
      try {
        const confirmed = await backendApi<{ state: HrState; id?: string }>("hr/command", { action, args: wireArgs, key: clientCommandKey() });
        if (active.current && pending.current === 1) { commit(confirmed.state); setLoaded(true); }
        return confirmed.id ?? null;
      } catch (cause) {
        toast.error((cause as Error).message);
        return null;
      } finally { pending.current--; }
    });
    queue.current = request.then(() => {});
    return request;
  }

  return <HrContext.Provider value={{ ...data,
    createEmployee: (...args) => executeForId("createEmployee", ...args),
    updateEmployee: (...args) => execute("updateEmployee", ...args),
    createContract: (...args) => execute("createContract", ...args),
    markContractSigned: (...args) => execute("markContractSigned", ...args),
    verifyContract: (...args) => execute("verifyContract", ...args),
    applyAssetAction: (...args) => execute("applyAssetAction", ...args),
    resolveAttendance: (...args) => execute("resolveAttendance", ...args),
    punchAttendance: (...args) => execute("punchAttendance", ...args),
    confirmAttendance: (...args) => execute("confirmAttendance", ...args),
    submitAttendanceExplanation: (...args) => execute("submitAttendanceExplanationAction", ...args),
    reviewAttendanceExplanation: (...args) => execute("reviewAttendanceExplanationAction", ...args),
    assignProbation: (...args) => execute("assignProbation", ...args),
    saveProbationDraft: (...args) => execute("saveProbationDraft", ...args),
    evaluateProbation: (...args) => execute("evaluateProbation", ...args),
    decideProbation: (...args) => execute("decideProbation", ...args),
    openPeriod: (...args) => execute("openPeriod", ...args),
    closePeriod: (...args) => execute("closePeriod", ...args),
    reopenPeriod: (...args) => execute("reopenPeriod", ...args),
    recordExport: (...args) => execute("recordExport", ...args),
    adjustLeave: (...args) => execute("adjustLeave", ...args),
    createCase: (...args) => executeForId("createCase", ...args),
    changeOffboarding: (...args) => execute("changeOffboarding", ...args),
    completeCaseTask: (...args) => execute("completeCaseTask", ...args),
    completeAccountOffboarding: (...args) => execute("completeAccountOffboarding", ...args),
    completeAccountOnboarding: (...args) => execute("completeAccountOnboarding", ...args),
    savePolicyDraft: (...args) => execute("savePolicyDraft", ...args),
    publishPolicy: (...args) => execute("publishPolicy", ...args),
    createRequisition: (...args) => execute("createRequisition", ...args),
    createCandidate: (...args) => execute("createCandidate", ...args),
    updateCandidate: (...args) => execute("updateCandidate", ...args),
    convertCandidate: (...args) => executeForId("convertCandidate", ...args),
    updateOrganization: (...args) => execute("updateOrganization", ...args),
    resetHrDemo,
  }}>{children}</HrContext.Provider>;
}

export function useHrDemo() { const context = useContext(HrContext); if (!context) throw new Error("useHrDemo must be used inside HrDemoProvider"); return context; }

function normalizeHrSnapshot(snapshot: HrState): HrState {
  const addedPeople = initialHrState.employees.filter((item) => ["OH-0001", "OH-0301", "OH-0302"].includes(item.id) && !snapshot.employees.some((person) => person.id === item.id));
  const baseReview = initialHrState.probationReviews[0];
  const needsReview = snapshot.employees.some((item) => item.id === baseReview.employeeId && item.status === "probation") && !snapshot.probationReviews?.some((item) => item.employeeId === baseReview.employeeId);
  return {
    ...snapshot,
    employees: [...snapshot.employees.map((item) => item.employmentType === "Thử việc" ? { ...item, employmentType: "Toàn thời gian" } : item), ...addedPeople],
    assetHandovers: normalizeAssetHandovers(snapshot.assets, snapshot.assetHandovers),
    ...normalizeAttendanceSnapshot(snapshot),
    shiftAssignments: [...(snapshot.shiftAssignments ?? []), ...initialHrState.shiftAssignments.filter((seed) => !(snapshot.shiftAssignments ?? []).some((item) => item.id === seed.id))],
    selfPunches: Array.isArray(snapshot.selfPunches) ? snapshot.selfPunches : [],
    probationReviews: [...(Array.isArray(snapshot.probationReviews) ? snapshot.probationReviews : []), ...(needsReview ? [baseReview] : [])],
    organization: { ...snapshot.organization, teams: snapshot.organization.teams.map((team) => team.id === "TEAM-DP" ? { ...team, memberIds: [...new Set([...team.memberIds, ...addedPeople.filter((person) => person.primaryTeamId === team.id).map((person) => person.id)])] } : team) },
    contracts: snapshot.contracts.map((item) => item.type === "Không xác định thời hạn" ? { ...item, endsAt: null } : item),
    policies: snapshot.policies.map((item) => item.status === "active" && item.effectiveAt > hrToday() ? { ...item, status: "scheduled" } : item),
  };
}
