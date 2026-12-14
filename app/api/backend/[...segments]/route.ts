import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { changeReportGrant, decideWfh, DemoError, login, logout, readRequest, readState, reports, submitWfh } from "@/lib/backend-demo/service";
import { generateWorkflowDraft, listWorkflowDrafts, saveWorkflowDraft } from "@/lib/backend-demo/service";
import { workflowSchema } from "@/lib/workflow-designer/model";
import { WorkflowProviderError } from "@/lib/workflow-designer/provider";
import { readIam, assignAccess, saveAccessTemplate, changeAccountStatus, readAudit, readIntegrations } from "@/lib/backend-demo/service";
import { changeMobileMail, readMobileMailbox, sendMobileMail } from "@/lib/backend-demo/service";
import { actOnLeave, changeWfhSession, createLeave, readLeaves, readWfhSessions, reconcileWfhSession } from "@/lib/backend-demo/operations";
import { readHrOperations, runHrCommand } from "@/lib/backend-demo/hr-operations";
import { hrCommandEnvelope } from "@/lib/backend-demo/hr-command-schema";
import { createStaffRequest, decideStaffRequest, finishStaffRequest, staffDecisionSchema, staffRequestSchema } from "@/lib/backend-demo/requests";
import { communicationSchema, readCommunications, runCommunication } from "@/lib/backend-demo/communications";
import { governanceSchema, provisionAccount, readGovernance, runGovernance } from "@/lib/backend-demo/governance";
import { branchCommand, changeBranches, readBranches } from "@/lib/backend-demo/branches";
import { changeProfile, noticeReceipts, profileCommand, readProfile, receiptCommand } from "@/lib/backend-demo/personal";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const cookieName = "ohriise_backend_session";
const authSchema = z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) }).strict();
const requestSchema = z.object({ date: z.string().max(10), reason: z.string().trim().min(10).max(2000), key: z.string().uuid() }).strict();
const decisionSchema = z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().trim().max(2000) }).strict();
const mobileMailSchema = z.object({ subject: z.string().trim().min(3).max(120), body: z.string().trim().min(5).max(3000), key: z.string().uuid() }).strict();
const mobileMailActionSchema = z.object({ id: z.string().max(100), action: z.enum(["read", "star", "archive", "unarchive", "trash", "restore"]) }).strict();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const recordId = z.string().min(1).max(120);
const leaveSchema = z.object({ key: z.string().uuid(), from: day, to: day, type: z.enum(["annual", "unpaid"]), portion: z.enum(["full", "morning", "afternoon"]), reason: z.string().trim().min(8).max(2000), handover: z.string().trim().min(1).max(200) }).strict();
const leaveActionSchema = z.object({ id: recordId, action: z.enum(["approve", "reject", "withdraw", "request-cancellation", "approve-cancellation", "reject-cancellation"]), note: z.string().max(2000) }).strict();
const wfhActionSchema = z.object({ requestId: recordId, expectedVersion: z.number().int().nonnegative(), action: z.enum(["check-in", "check-out", "save-report", "submit-report"]), reportText: z.string().max(3000).optional() }).strict();
const wfhReviewSchema = z.object({ requestId: recordId, expectedVersion: z.number().int().positive(), decision: z.enum(["confirmed", "excluded"]), reason: z.string().max(2000) }).strict();
const grantSchema = z.object({ accountId: z.string().max(100), permissionCode: z.literal("reports.view"), mode: z.enum(["inherit", "allow", "deny"]), reason: z.string().trim().min(8).max(1000), expectedVersion: z.number().int().positive() }).strict();
function json(value: unknown, status = 200) { return NextResponse.json(value, { status, headers: { "Cache-Control": "no-store, private", Vary: "Cookie" } }); }
async function handle(request: NextRequest) {
  try {
    const path = request.nextUrl.pathname.split("/").slice(3);
    const token = request.cookies.get(cookieName)?.value ?? "";
    if (request.method === "GET") {
      if (path.join("/") === "communications") return json(await readCommunications(token));
      if (path.join("/") === "hr") return json(await readHrOperations(token));
      if (path.join("/") === "leaves") return json(await readLeaves(token));
      if (path.join("/") === "wfh/sessions") return json(await readWfhSessions(token));
      if (path.join("/") === "mobile/mail") return json(await readMobileMailbox(token));
      if (path.join("/") === "iam/full") return json(await readIam(token));
      if (path.join("/") === "iam/governance") return json(await readGovernance(token));
      if (path.join("/") === "system/branches") return json(await readBranches(token));
      if (path.join("/") === "system/audit") return json(await readAudit(token));
      if (path.join("/") === "system/integrations") return json(await readIntegrations(token));
      if (path.join("/") === "profile") return json(await readProfile(token));
      if (path.join("/") === "notices/read") return json(await noticeReceipts(token));
      if (path[0] === "workflows" && path.length === 1) return json(await listWorkflowDrafts(token));
      if (path.length === 1 && ["state", "me"].includes(path[0])) {
        const state = await readState(token);
        return json(path[0] === "me" ? { user: state.user, businessDate: state.businessDate } : state);
      }
      if (path[0] === "requests" && path.length === 1) return json((await readState(token)).requests);
      if (path[0] === "requests" && path.length === 2) return json(await readRequest(token, path[1]));
      if (path[0] === "reports" && path.length === 1) return json(await reports(token, request.nextUrl.searchParams.get("employeeId") ?? undefined));
      if (path[0] === "iam" && path.length === 1) {
        const state = await readState(token);
        if (!state.user.allowedCodes.includes("admin.permissions.assign")) throw new DemoError(403, "Không có quyền IAM.");
        return json({ accounts: state.accounts, audit: state.audit });
      }
      return json({ error: "Không tìm thấy API." }, 404);
    }
    const origin = request.headers.get("origin");
    const localHost = process.env.NODE_ENV === "development" ? request.headers.get("host") : null;
    const expectedOrigin = process.env.DEMO_APP_ORIGIN
      ?? (localHost ? `${request.nextUrl.protocol}//${localHost}` : request.nextUrl.origin);
    if (!origin || origin !== expectedOrigin) return json({ error: "Origin không hợp lệ." }, 403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "Cần Content-Type application/json." }, 415);
    const bodyText = await request.text();
    if (Buffer.byteLength(bodyText) > 16_384) return json({ error: "Nội dung quá lớn." }, 413);
    let body: unknown;
    try { body = JSON.parse(bodyText); } catch { return json({ error: "JSON không hợp lệ." }, 400); }
    if (path.join("/") === "communications") return json(await runCommunication(token, communicationSchema.parse(body)));
    if (path.join("/") === "iam/governance") return json(await runGovernance(token, governanceSchema.parse(body)));
    if (path.join("/") === "iam/provision") return json(await provisionAccount(token, z.object({ employeeId: recordId }).strict().parse(body).employeeId), 201);
    if (path.join("/") === "system/branches") return json(await changeBranches(token, branchCommand.parse(body)));
    if (path.join("/") === "profile") return json(await changeProfile(token, profileCommand.parse(body)));
    if (path.join("/") === "notices/read") return json(await noticeReceipts(token, receiptCommand.parse(body).ids));
    if (path.join("/") === "staff-requests") return json(await createStaffRequest(token, staffRequestSchema.parse(body)), 201);
    if (path.join("/") === "staff-requests/decision") return json(await decideStaffRequest(token, staffDecisionSchema.parse(body)));
    if (path.join("/") === "staff-requests/finish") return json(await finishStaffRequest(token, staffDecisionSchema.extend({ caseId: recordId.optional() }).parse(body)));
    if (path.join("/") === "hr/command") return json(await runHrCommand(token, hrCommandEnvelope.parse(body)));
    if (path.join("/") === "leaves") return json(await createLeave(token, leaveSchema.parse(body)), 201);
    if (path.join("/") === "leaves/action") {
      const input = leaveActionSchema.parse(body);
      return json(await actOnLeave(token, input.id, input.action, input.note));
    }
    if (path.join("/") === "wfh/sessions") return json(await changeWfhSession(token, wfhActionSchema.parse(body)));
    if (path.join("/") === "wfh/review") return json(await reconcileWfhSession(token, wfhReviewSchema.parse(body)));
    if (path.join("/") === "mobile/mail") return json(await sendMobileMail(token, mobileMailSchema.parse(body)), 201);
    if (path.join("/") === "mobile/mail/state") return json(await changeMobileMail(token, mobileMailActionSchema.parse(body)));
    const scope = z.object({ type: z.enum(["self", "team", "department", "branch", "company"]), target: z.string().trim().max(100).optional() }).strict();
    if (path.join("/") === "iam/assignment") return json(await assignAccess(token, z.object({ accountId: z.string().max(100), expectedVersion: z.number().int().positive(), templateIds: z.array(z.string().max(100)).max(30), overrides: z.record(z.string(), z.enum(["inherit", "allow", "deny"])), scope }).strict().parse(body)));
    if (path.join("/") === "iam/account-status") return json(await changeAccountStatus(token, z.object({ accountId: z.string(), expectedVersion: z.number().int().positive(), status: z.enum(["active", "locked", "pending", "inactive"]) }).strict().parse(body)));
    if (path.join("/") === "iam/template") return json(await saveAccessTemplate(token, z.object({ id: z.string().max(100), name: z.string().trim().min(2).max(120), code: z.string().trim().min(2).max(100), description: z.string().max(1000), type: z.enum(["system", "custom"]), status: z.enum(["active", "inactive"]), permissionCodes: z.array(z.string().max(100)).max(150), lockedCodes: z.array(z.string().max(100)).max(150), scopeCompatibility: z.array(z.enum(["self", "team", "department", "branch", "company"])).min(1), expectedVersion: z.number().int().nonnegative() }).strict().parse(body)));
    if (path[0] === "workflows" && path[1] === "generate" && path.length === 2) {
      const input = z.object({ prompt: z.string().trim().min(20).max(2000), mode: z.enum(["gemini", "simulation"]).default("gemini") }).strict().parse(body);
      return json(await generateWorkflowDraft(token, input.prompt, input.mode), 201);
    }
    if (path[0] === "workflows" && path.length === 2) {
      const input = z.object({ workflow: workflowSchema, expectedVersion: z.number().int().positive(), confirm: z.boolean() }).strict().parse(body);
      return json(await saveWorkflowDraft(token, path[1], input));
    }
    if (path[0] === "login" && path.length === 1) {
      const input = authSchema.parse(body);
      const result = await login(input.email, input.password);
      if ("error" in result) return json({ error: result.error }, result.status);
      const response = json({ user: result.user });
      response.cookies.set(cookieName, result.token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 8 * 3600 });
      return response;
    }
    if (path[0] === "logout" && path.length === 1) {
      await logout(token);
      const response = json({ ok: true }); response.cookies.delete(cookieName); return response;
    }
    if (path[0] === "requests" && path.length === 1) return json(await submitWfh(token, requestSchema.parse(body)), 201);
    if (path[0] === "requests" && path[2] === "decision" && path.length === 3) {
      const input = decisionSchema.parse(body); return json(await decideWfh(token, path[1], input.decision, input.note));
    }
    if (path[0] === "iam" && path[1] === "grants" && path.length === 2) {
      const input = grantSchema.parse(body);
      return json(await changeReportGrant(token, input.accountId, input.mode, input.reason, input.expectedVersion));
    }
    return json({ error: "Không tìm thấy API." }, 404);
  } catch (error) {
    if (error instanceof DemoError || error instanceof WorkflowProviderError) return json({ error: error.message }, error.status);
    if (error instanceof z.ZodError) return json({ error: "Dữ liệu không hợp lệ. Kiểm tra các trường bắt buộc và nội dung yêu cầu." }, 400);
    console.error("Backend demo request failed", error instanceof Error ? error.name : "UnknownError");
    return json({ error: "Backend chưa sẵn sàng. Kiểm tra cấu hình lưu trữ và kết nối DB trên server." }, 503);
  }
}
export const GET = handle;
export const POST = handle;
