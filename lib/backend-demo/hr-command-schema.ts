import { z } from "zod";
import type { HrActionName } from "../../features/hr/hr-actions";

const id = z.string().trim().min(1).max(120);
const text = z.string().trim().max(3000);
const name = z.string().trim().min(1).max(200);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const stamp = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(stamp.getTime()) && stamp.toISOString().slice(0, 10) === value;
});
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const count = z.number().int().nonnegative();
const version = z.number().int().positive();
const email = z.string().trim().email().max(200);
const employment = z.enum(["active", "probation", "inactive"]);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const employee = z.object({ name, email, branch: name, department: name, position: name, managerId: id.optional(), primaryTeamId: id.optional(), employmentType: name, startDate: date, status: employment, phone: text, address: text }).strict();
const employeePatch = employee.pick({ name: true, email: true, employmentType: true, startDate: true, status: true, phone: true, address: true }).partial();
const contract = z.object({ employeeId: id, type: name, startsAt: date, endsAt: date.nullable(), note: text,
  status: z.literal("draft").optional(), document: z.literal("missing").optional(), ownerId: id.optional() }).strict();
const assetBase = z.object({ assetId: id, expectedVersion: version, at: z.string().optional(), actorId: id.optional() });
const asset = z.discriminatedUnion("type", [
  assetBase.extend({ type: z.enum(["issue", "transfer"]), employeeId: id, condition: name, accessories: name, evidence: text }).strict(),
  assetBase.extend({ type: z.literal("acknowledge"), employeeId: id }).strict(),
  assetBase.extend({ type: z.literal("request-return"), reason: text }).strict(),
  assetBase.extend({ type: z.literal("complete-return"), condition: name, evidence: text }).strict(),
]);
const resolution = z.object({ attendanceId: id, resolution: z.enum(["explanation", "approved", "rejected"]), reason: text,
  correctionIn: z.union([time, z.literal("")]).optional(), correctionOut: z.union([time, z.literal("")]).optional(),
  actor: text.optional(), at: z.string().optional(), businessDate: date.optional(), businessTime: time.optional(), expectedVersion: version }).strict();
const confirmation = z.object({ attendanceId: id, employeeId: id, expectedVersion: version, decision: z.enum(["confirmed", "disputed", "exception"]), reason: text,
  actorId: id.optional(), actor: text.optional(), at: z.string().optional() }).strict();
const assessment = z.object({ outcome: z.enum(["pass", "fail"]), scores: z.array(z.object({ id, score: z.number().int().min(0).max(5), comment: text }).strict()).max(20), evidence: text, updatedAt: z.string().max(50) }).strict();
const offboarding = z.object({ lastWorkingDay: date, disableAt: z.string().max(50), sourceType: z.enum(["employee-request", "employer-decision", "contract-expiry", "other"]), reason: text, sourceReference: text }).strict();
const policy = z.object({ group: name, name, value: name, scope: name, effectiveAt: date }).strict();
const requisition = z.object({ title: name, department: name, branch: name, criteria: text }).strict();
const candidate = z.object({ name, email, requisitionId: id, experience: text, skills: text, cvSummary: text }).strict();
const stage = z.enum(["new", "screening", "interview", "assessment", "offer", "rejected"]);
const organization = z.discriminatedUnion("type", [
  z.object({ type: z.literal("department.save"), id: id.optional(), value: z.object({ code: id, name, parentId: id.optional(), branch: name, managerId: id.optional(), description: text, status: z.enum(["active", "inactive"]), effectiveAt: date }).strict() }).strict(),
  z.object({ type: z.literal("department.deactivate"), id, effectiveAt: date }).strict(),
  z.object({ type: z.literal("team.save"), id: id.optional(), initialMemberIds: z.array(id).max(100).optional(), value: z.object({ code: id, name, type: z.enum(["functional", "project"]), departmentId: id, leadId: id.optional(), description: text, startsAt: date, endsAt: date.optional(), status: z.enum(["active", "closed"]) }).strict() }).strict(),
  z.object({ type: z.literal("team.member"), teamId: id, employeeId: id, action: z.enum(["add-primary", "add-additional", "remove"]) }).strict(),
  z.object({ type: z.literal("transfer"), employeeIds: z.array(id).min(1).max(100), departmentId: id, teamId: id.optional(), teamMode: z.enum(["primary", "additional"]), managerId: id.optional(), position: name.optional(), effectiveAt: date, reason: text, pendingRequestIds: z.array(id).max(200).optional() }).strict(),
]);

export const hrCommandArgs = {
  createEmployee: z.tuple([employee]),
  updateEmployee: z.tuple([id, employeePatch]),
  createContract: z.tuple([contract]),
  markContractSigned: z.tuple([id, text]),
  verifyContract: z.tuple([id, text, text]),
  applyAssetAction: z.tuple([asset]),
  resolveAttendance: z.tuple([resolution]),
  punchAttendance: z.tuple([z.enum(["check-in", "check-out"]), z.enum(["manual", "gps", "card", "fingerprint", "face"]).optional()]),
  confirmAttendance: z.tuple([confirmation]),
  submitAttendanceExplanationAction: z.tuple([id, version, text]),
  reviewAttendanceExplanationAction: z.tuple([id, z.enum(["confirmed", "rejected"]), text]),
  assignProbation: z.tuple([id, date, id.optional()]),
  saveProbationDraft: z.tuple([id, version, assessment]),
  evaluateProbation: z.tuple([id, version, z.enum(["pass", "fail"]), text, assessment.optional()]),
  decideProbation: z.tuple([id, version, z.enum(["activate", "offboard"]), text]),
  openPeriod: z.tuple([month]),
  closePeriod: z.tuple([month, text.optional(), z.array(z.unknown()).max(500).optional()]),
  reopenPeriod: z.tuple([month, text]),
  recordExport: z.tuple([month, text, count, version]),
  adjustLeave: z.tuple([id, z.number().min(-12).max(12).multipleOf(.5), text]),
  createCase: z.tuple([id, z.enum(["onboarding", "offboarding"]), offboarding.optional()]),
  changeOffboarding: z.tuple([id, z.enum(["cancel", "reschedule"]), text, offboarding.optional()]),
  completeCaseTask: z.tuple([id, id, text]),
  completeAccountOnboarding: z.tuple([id, id, text]),
  completeAccountOffboarding: z.tuple([id, text]),
  savePolicyDraft: z.tuple([policy]),
  publishPolicy: z.tuple([id]),
  createRequisition: z.tuple([requisition]),
  createCandidate: z.tuple([candidate]),
  updateCandidate: z.tuple([id, z.object({ stage: stage.optional(), note: text.optional() }).strict()]),
  convertCandidate: z.tuple([id]),
  updateOrganization: z.tuple([organization, z.unknown().optional()]),
} satisfies Record<HrActionName, z.ZodType>;

export const hrCommandEnvelope = z.object({ action: z.string().min(1).max(60), key: z.string().uuid(), args: z.array(z.unknown()).max(6) }).strict();
