/* eslint-disable @typescript-eslint/no-require-imports -- Real HTTP with an isolated DB and a test-only Gemini stub. */
const test = require("node:test"), assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs"), { tmpdir } = require("node:os"), { join } = require("node:path");
const { spawn } = require("node:child_process"), http = require("node:http"), net = require("node:net");
require("../scripts/backend-demo-register.cjs");
const { simulateWorkflow } = require("../lib/workflow-designer/model.ts");
test("workflow HTTP: real auth, Gemini stub, edits, branching, isolation, errors and restart", { timeout: 120_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "ohriise-workflow-test-"));
  process.env.DEMO_SQLITE_PATH = join(directory, "audit.sqlite"); process.env.DATABASE_URL = "";
  const { seedBackend } = require("../lib/backend-demo/service.ts"), { closeRepository, transaction } = require("../lib/backend-demo/repository.ts");
  const passwords = { employee: "Employee-workflow-test-only", hr: "Hr-workflow-test-only", admin: "Admin-workflow-test-only", "team-lead": "Lead-workflow-test-only" };
  const users = await seedBackend(passwords); await closeRepository();
  let stubStatus = 200;
  const stub = http.createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    assert.ok(body.generationConfig.responseJsonSchema); assert.ok(req.headers["x-goog-api-key"]);
    res.writeHead(stubStatus, { "Content-Type": "application/json" });
    res.end(JSON.stringify(stubStatus === 200 ? { candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(simulateWorkflow(body.contents[0].parts[0].text)) }] } }] } : { error: "test provider failure" }));
  });
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
  const port = await new Promise((resolve) => { const socket = net.createServer(); socket.listen(0, "127.0.0.1", () => { const p = socket.address().port; socket.close(() => resolve(p)); }); });
  const origin = `http://localhost:${port}`;
  let server, logs = "";
  async function start(configured) {
    logs = "";
    server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--port", String(port)], { env: { ...process.env, DATABASE_URL: "", VERCEL: "", DEMO_REQUIRE_POSTGRES: "", DEMO_APP_ORIGIN: origin, GEMINI_API_KEY: configured ? "test-stub-key" : "", WORKFLOW_AI_ENDPOINT: `http://127.0.0.1:${stub.address().port}`, NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"] });
    server.stdout.on("data", (d) => { logs += d; }); server.stderr.on("data", (d) => { logs += d; });
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) { try { if ((await fetch(`${origin}/api/backend/me`)).status === 401) return; } catch { /* Wait for listener. */ } await new Promise((resolve) => setTimeout(resolve, 150)); }
    throw Error(`Server unavailable: ${logs}`);
  }
  async function stop() { if (!server || server.exitCode !== null) return; const child = server; await new Promise((resolve) => { child.once("exit", resolve); child.kill(); }); server = undefined; }
  async function call(path, cookie, body) {
    const response = await fetch(`${origin}/api/backend/${path}`, { method: body === undefined ? "GET" : "POST", headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { Origin: origin, "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
  }
  try {
    await start(false);
    const sessions = {};
    for (const user of users) sessions[user.role] = (await call("login", null, { email: user.email, password: passwords[user.role] })).cookie;
    const prompt = "Nhân viên yêu cầu đào tạo, HR kiểm tra. Nếu chi phí trên 5 triệu thì kế toán duyệt.";
    assert.equal((await call("workflows")).status, 401);
    assert.equal((await call("workflows/generate", sessions.employee, { prompt })).status, 403);
    assert.equal((await call("workflows/generate", sessions.hr, { prompt })).status, 503);
    let result = await call("workflows/generate", sessions.hr, { prompt, mode: "simulation" });
    assert.equal(result.status, 201); const existing = result.data.id;
    await stop(); await start(true);
    assert.equal((await call("workflows", sessions.hr)).data.drafts[0].id, existing);
    result = await call("workflows/generate", sessions.hr, { prompt, mode: "gemini" });
    assert.equal(result.status, 201); const draft = result.data; assert.equal(draft.mode, "gemini");
    assert.equal((await call("workflows", sessions.admin)).data.drafts.length, 0);
    assert.equal((await call(`workflows/${draft.id}`, sessions.admin, { workflow: draft.workflow, expectedVersion: 1, confirm: true })).status, 404);
    draft.workflow.name = "Đào tạo nội bộ đã chỉnh"; draft.workflow.steps[0].role = "Nhân viên đề xuất";
    const saved = await call(`workflows/${draft.id}`, sessions.hr, { workflow: draft.workflow, expectedVersion: 1, confirm: true });
    assert.equal(saved.status, 200); assert.equal(saved.data.status, "confirmed-demo"); assert.equal(saved.data.version, 2);
    assert.equal((await call(`workflows/${draft.id}`, sessions.hr, { workflow: draft.workflow, expectedVersion: 1, confirm: true })).status, 409);
    draft.workflow.steps.find((step) => step.kind === "condition").yes = "missing";
    assert.equal((await call(`workflows/${draft.id}`, sessions.hr, { workflow: draft.workflow, expectedVersion: 2, confirm: true })).status, 400);
    const travel = await call("workflows/generate", sessions.hr, { prompt: "Nhân viên xin công tác, trưởng phòng duyệt và Giám đốc xác nhận.", mode: "gemini" });
    assert.equal(travel.status, 201); assert.match(travel.data.workflow.name, /công tác/);
    const iam = await call("iam/full", sessions.admin);
    assert.equal(iam.status, 200); assert.equal(iam.data.accounts.length, 4);
    assert.equal((await call("iam/full", sessions["team-lead"])).status, 403);
    assert.equal((await call("me", sessions["team-lead"])).data.user.role, "team-lead");
    const employeeAccount = iam.data.accounts.find((item) => item.employeeId === "OH-0266");
    const baseline = { accountId: employeeAccount.id, templateIds: employeeAccount.templateIds, overrides: employeeAccount.overrides, scope: employeeAccount.scope };
    assert.equal((await call("workflows", sessions.employee)).status, 403);
    const granted = await call("iam/assignment", sessions.admin, { ...baseline, overrides: { ...baseline.overrides, "workflow.design": "allow", "reports.view": "allow" }, expectedVersion: employeeAccount.serverVersion });
    assert.equal(granted.status, 200); assert.equal(granted.data.role, "employee");
    const employeeMe = (await call("me", sessions.employee)).data.user;
    assert.ok(employeeMe.allowedCodes.includes("workflow.design"));
    const { applyAdminAccess } = require("../lib/authorization/admin-access.ts");
    const { getPersona } = require("../lib/authorization/personas.ts");
    const { navigationFor } = require("../lib/navigation.ts");
    const projection = applyAdminAccess(getPersona("employee"), { employeeId: employeeMe.employeeId, status: "active", scope: employeeMe.scope.type, branch: employeeMe.branch, department: employeeMe.department, allowedCodes: employeeMe.allowedCodes });
    assert.ok(navigationFor(projection).flatMap((group) => group.items).some((item) => item.id === "workflow-designer"));
    const employeeDraft = await call("workflows/generate", sessions.employee, { prompt, mode: "gemini" });
    assert.equal(employeeDraft.status, 201);
    assert.equal((await call(`workflows/${employeeDraft.data.id}`, sessions.employee, { workflow: employeeDraft.data.workflow, expectedVersion: 1, confirm: true })).status, 200);
    const revoked = await call("iam/assignment", sessions.admin, { ...baseline, overrides: { ...baseline.overrides, "workflow.design": "deny" }, expectedVersion: employeeMe.version });
    assert.equal(revoked.status, 200);
    assert.equal((await call("workflows", sessions.employee)).status, 403);
    assert.equal((await call("workflows/generate", sessions.employee, { prompt })).status, 403);
    assert.equal((await call(`workflows/${employeeDraft.data.id}`, sessions.employee, { workflow: employeeDraft.data.workflow, expectedVersion: 2, confirm: true })).status, 403);
    const restoredAccess = await call("iam/assignment", sessions.admin, { ...baseline, expectedVersion: revoked.data.version });
    assert.equal(restoredAccess.status, 200); assert.equal(restoredAccess.data.role, "employee");
    const hrAccount = (await call("iam/full", sessions.admin)).data.accounts.find((item) => item.employeeId === "OH-0091");
    const hrBaseline = { accountId: hrAccount.id, templateIds: hrAccount.templateIds, overrides: hrAccount.overrides, scope: hrAccount.scope };
    const scoped = await call("iam/assignment", sessions.admin, { ...hrBaseline, scope: { type: "branch", target: "HN-CG" }, expectedVersion: hrAccount.serverVersion });
    assert.equal(scoped.status, 200);
    assert.equal((await call("reports?employeeId=OH-0266", sessions.hr)).status, 403);
    assert.equal((await call("iam/assignment", sessions.admin, { ...hrBaseline, expectedVersion: scoped.data.version })).status, 200);
    stubStatus = 429; assert.equal((await call("workflows/generate", sessions.hr, { prompt })).status, 429);
    stubStatus = 500; assert.equal((await call("workflows/generate", sessions.hr, { prompt })).status, 502);
    assert.equal((await call("workflows", sessions.hr)).data.drafts.length, 3);
    await stop(); await start(false);
    const restored = (await call("workflows", sessions.hr)).data.drafts.find((item) => item.id === draft.id);
    assert.equal(restored.workflow.name, "Đào tạo nội bộ đã chỉnh"); assert.equal(restored.status, "confirmed-demo");
    await stop();
    const count = await transaction((state) => state.requests.length); assert.equal(count, 0);
  } finally { await stop(); await closeRepository(); await new Promise((resolve) => stub.close(resolve)); rmSync(directory, { recursive: true, force: true }); }
});
