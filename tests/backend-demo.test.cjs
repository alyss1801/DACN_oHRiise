/* eslint-disable @typescript-eslint/no-require-imports -- Real HTTP/session/persistence integration test against next start. */
const assert = require("node:assert/strict");
const test = require("node:test");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { spawn } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const net = require("node:net");
require("../scripts/backend-demo-register.cjs");

test("four authenticated roles share requests, HR operations, mail and IAM while preserving scopes and data", { timeout: 120_000 }, async () => {
  const directory = mkdtempSync(join(tmpdir(), "ohriise-backend-test-"));
  process.env.DEMO_SQLITE_PATH = join(directory, "demo.sqlite");
  process.env.DATABASE_URL = "";
  const { seedBackend } = require("../lib/backend-demo/service.ts");
  const { closeRepository, transaction } = require("../lib/backend-demo/repository.ts");
  const passwords = { employee: "Employee-test-only-2026", "team-lead": "Lead-test-only-2026", hr: "Hr-test-only-2026", admin: "Admin-test-only-2026" };
  const users = await seedBackend(passwords);
  await assert.rejects(seedBackend(passwords), /không ghi đè/);
  await closeRepository();
  const port = await new Promise((resolve) => { const socket = net.createServer(); socket.listen(0, "127.0.0.1", () => { const port = socket.address().port; socket.close(() => resolve(port)); }); });
  const origin = `http://localhost:${port}`;
  let server;
  let logs = "";
  async function start() {
    logs = "";
    server = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--port", String(port)], { cwd: join(__dirname, ".."), env: { ...process.env, DATABASE_URL: "", DEMO_APP_ORIGIN: origin, DEMO_REQUIRE_POSTGRES: "", VERCEL: "", NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"] });
    server.stdout.on("data", (data) => { logs += data; }); server.stderr.on("data", (data) => { logs += data; });
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline) {
      try { const result = await fetch(`${origin}/api/backend/me`); if (result.status === 401) return; } catch { /* Wait for real server listener. */ }
      if (server.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    throw new Error(`Server did not start: ${logs}`);
  }
  async function stop() {
    const child = server;
    server = undefined;
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill(); await exited;
  }
  async function call(path, cookie, body, customOrigin = origin) {
    const response = await fetch(`${origin}/api/backend/${path}`, { method: body === undefined ? "GET" : "POST", headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { Origin: customOrigin, "Content-Type": "application/json" }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json();
    return { status: response.status, data, cookie: response.headers.get("set-cookie") };
  }
  async function expect(role, path, body, status = 200) {
    const result = await call(path, sessions[role], body);
    assert.equal(result.status, status, `${role} ${path} ${body?.action ?? ""}: ${JSON.stringify(result.data)}`);
    return result.data;
  }
  const sessions = {};
  const hrCommand = (role, action, args, status) => expect(role, "hr/command", { action, args, key: randomUUID() }, status);
  try {
    await start();
    assert.equal((await call("state")).status, 401);
    assert.equal((await call("login", null, { email: users[0].email, password: "incorrect" })).status, 401);
    for (const user of users) {
      const result = await call("login", null, { email: user.email, password: passwords[user.role] });
      assert.equal(result.status, 200, JSON.stringify(result.data));
      assert.match(result.cookie, /HttpOnly/i); assert.match(result.cookie, /SameSite=lax/i);
      sessions[user.role] = result.cookie.split(";")[0];
    }
    assert.equal(new Set(Object.values(sessions)).size, 4);
    for (const role of Object.keys(passwords)) assert.equal((await call("me", sessions[role])).data.user.role, role);
    assert.equal((await call("reports", sessions.employee)).status, 403);
    assert.equal((await call("iam", sessions.employee)).status, 403);
    assert.equal((await call("iam", sessions.hr)).status, 403);
    const initialMailbox = await call("mobile/mail", sessions.employee);
    assert.equal(initialMailbox.status, 200);
    assert.equal(initialMailbox.data.recipient.address, users.find((user) => user.role === "hr").email);
    assert.deepEqual(initialMailbox.data.inbox, []);
    const email = { subject: "Kế hoạch làm việc từ xa", body: "Em gửi kế hoạch công việc ngày mai để chị Lan theo dõi.", key: randomUUID() };
    const sentMail = await call("mobile/mail", sessions.employee, email);
    assert.equal(sentMail.status, 201);
    assert.equal((await call("mobile/mail", sessions.employee, email)).data.id, sentMail.data.id);
    const [employeeMailbox, hrMailbox] = await Promise.all([
      call("mobile/mail", sessions.employee), call("mobile/mail", sessions.hr),
    ]);
    assert.equal(employeeMailbox.data.sent.length, 1);
    assert.equal(employeeMailbox.data.sent[0].id, sentMail.data.id);
    assert.deepEqual(hrMailbox.data.inbox.map(({ id, subject, body }) => ({ id, subject, body })), [
      { id: sentMail.data.id, subject: email.subject, body: email.body },
    ]);
    assert.equal(hrMailbox.data.messages[0].id, sentMail.data.id);
    const hrWebLogin = await call("login", null, { email: users.find((user) => user.role === "hr").email, password: passwords.hr });
    assert.equal(hrWebLogin.status, 200);
    const hrWebSession = hrWebLogin.cookie.split(";")[0];
    assert.notEqual(hrWebSession, sessions.hr);
    assert.equal((await call("mobile/mail", hrWebSession)).data.messages[0].id, sentMail.data.id);
    assert.equal((await call("mobile/mail/state", hrWebSession, { id: sentMail.data.id, action: "read" })).status, 200);
    assert.ok((await call("mobile/mail", sessions.hr)).data.messages[0].readBy.includes(users.find((user) => user.role === "hr").email));
    assert.equal((await call("mobile/mail", sessions.admin)).status, 403);
    const reply = await call("mobile/mail", hrWebSession, { subject: "Đã nhận kế hoạch", body: "Chị đã nhận nội dung và sẽ xem đơn WFH.", key: randomUUID() });
    assert.equal(reply.status, 201);
    assert.equal((await call("mobile/mail", sessions.employee)).data.inbox[0].id, reply.data.id);
    assert.equal((await call("logout", hrWebSession, {})).status, 200);
    await transaction((database) => {
      const { operationsFor } = require("../lib/backend-demo/operations.ts");
      const { hr } = operationsFor(database);
      hr.contracts = hr.contracts.filter(item => item.document !== "demo");
    });
    await closeRepository();
    const currentContracts = {};
    for (const role of Object.keys(passwords)) {
      const { user, businessDate } = await expect(role, "me");
      const { contracts } = await expect(role, "hr");
      const sample = contracts.find(item => item.id === `HD-DEMO-${user.employeeId}`);
      assert.equal(sample.document, "demo");
      assert.equal(sample.startsAt, businessDate);
      assert.ok(sample.endsAt > businessDate);
      assert.equal(contracts.filter(item => item.document === "demo").length, role === "hr" ? 4 : 1);
      if (role === "team-lead") assert.ok(contracts.some(item => item.id === "HD-2026-092" && item.endsAt === null));
      currentContracts[role] = sample;
    }
    const person = (await call("me", sessions.employee)).data.user;
    const now = (await call("me", sessions.employee)).data.businessDate;
    const date = new Date(`${now}T12:00:00Z`);
    while ([0, 6].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
    const input = { date: date.toISOString().slice(0, 10), reason: "Hoàn thiện báo cáo nhân sự của nhóm tại nhà.", key: randomUUID() };
    assert.equal((await call("requests", sessions.employee, input, "https://attacker.invalid")).status, 403);
    assert.equal((await call("requests", sessions.employee, { ...input, employeeId: "OH-0091" })).status, 400);
    const created = await call("requests", sessions.employee, input);
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const id = created.data.id;
    assert.equal(created.data.employeeId, person.employeeId);
    assert.equal(created.data.approverId, "OH-0091");
    const retries = await Promise.all([call("requests", sessions.employee, input), call("requests", sessions.employee, input)]);
    assert.ok(retries.every((result) => result.status === 201 && result.data.id === id));
    const sent = await call("requests", sessions.employee);
    assert.equal(sent.data.length, 1);
    assert.equal((await call("requests", sessions.hr)).data[0].id, id);
    assert.equal((await call(`requests/${id}`, sessions.admin)).status, 404);
    assert.equal((await call("requests", sessions.admin)).data.length, 0);
    await transaction((database) => { database.users.find((user) => user.role === "hr").account.scope = { type: "branch", target: "HN-CG" }; });
    assert.equal((await call("requests", sessions.hr)).data.length, 0);
    assert.equal((await call(`requests/${id}`, sessions.hr)).status, 404);
    assert.equal((await call(`requests/${id}/decision`, sessions.hr, { decision: "approved", note: "Sai phạm vi chi nhánh" })).status, 403);
    await transaction((database) => { database.users.find((user) => user.role === "hr").account.scope = { type: "company" }; });
    await closeRepository();
    assert.equal((await call(`requests/${id}/decision`, sessions.employee, { decision: "approved", note: "Tự duyệt" })).status, 403);
    assert.equal((await call(`requests/${id}/decision`, sessions.admin, { decision: "approved", note: "Admin duyệt" })).status, 403);
    const decisions = await Promise.all([call(`requests/${id}/decision`, sessions.hr, { decision: "approved", note: "Đã bố trí công việc và kiểm tra kế hoạch." }), call(`requests/${id}/decision`, sessions.hr, { decision: "approved", note: "Bấm lặp" })]);
    assert.deepEqual(decisions.map((item) => item.status).sort(), [200, 409]);
    assert.equal((await call(`requests/${id}`, sessions.employee)).data.status, "approved");
    const grant = { accountId: person.id, permissionCode: "reports.view", mode: "allow", reason: "Cấp quyền báo cáo để trình bày hội đồng.", expectedVersion: person.version };
    assert.equal((await call("iam/grants", sessions.hr, grant)).status, 403);
    assert.equal((await call("iam/grants", sessions.admin, { ...grant, permissionCode: "admin.permissions.assign" })).status, 400);
    const allowed = await call("iam/grants", sessions.admin, grant);
    assert.equal(allowed.status, 200);
    assert.ok((await call("me", sessions.employee)).data.user.allowedCodes.includes("reports.view"));
    const report = await call("reports", sessions.employee);
    assert.equal(report.status, 200); assert.equal(report.data.length, 1); assert.equal(report.data[0].employeeId, person.employeeId); assert.equal(report.data[0].approved, 1);
    assert.equal((await call("reports?employeeId=OH-0091", sessions.employee)).status, 403);
    assert.equal((await call("reports?employeeId=OH-0266", sessions.admin)).status, 403);
    assert.equal((await call("iam/grants", sessions.admin, { ...grant, mode: "deny" })).status, 409);
    const revocations = await Promise.all([call("iam/grants", sessions.admin, { ...grant, mode: "deny", expectedVersion: allowed.data.version }), call("iam/grants", sessions.admin, { ...grant, mode: "deny", expectedVersion: allowed.data.version })]);
    assert.deepEqual(revocations.map((item) => item.status).sort(), [200, 409]);
    assert.ok(!(await call("me", sessions.employee)).data.user.allowedCodes.includes("reports.view"));
    assert.equal((await call("reports", sessions.employee)).status, 403);
    const publicState = JSON.stringify((await call("state", sessions.admin)).data);
    assert.ok(!publicState.includes("passwordHash")); assert.ok(!publicState.includes("salt"));
    assert.ok(!publicState.includes(input.reason));
    const employee = (await expect("employee", "me")).user;
    const lead = (await expect("team-lead", "me")).user;
    const hr = (await expect("hr", "me")).user;
    const accountDirectory = (await expect("admin", "iam/full")).accounts;
    const accountFor = (user) => accountDirectory.find(item => item.employeeId === user.employeeId).id;
    const leaveDate = new Date(date);
    do { leaveDate.setUTCDate(leaveDate.getUTCDate() + 1); } while ([0, 6].includes(leaveDate.getUTCDay()));
    const leaveDay = leaveDate.toISOString().slice(0, 10);
    const sendLeave = () => expect("employee", "leaves", { key: randomUUID(), from: leaveDay, to: leaveDay, type: "annual", portion: "full", reason: "Nghỉ phép theo kế hoạch.", handover: "Bàn giao công việc trước ngày nghỉ" }, 201);
    const directLeave = (await sendLeave()).requests.find(item => item.from === leaveDay);
    assert.equal(directLeave.status, "hr-pending");
    await expect("employee", "leaves/action", { id: directLeave.id, action: "withdraw", note: "" });
    await hrCommand("hr", "updateOrganization", [{ type: "transfer", employeeIds: [employee.employeeId], departmentId: "DEPT-PROD", teamMode: "additional", managerId: lead.employeeId, effectiveAt: now, reason: "Bàn giao công việc cho quản lý mới." }]);
    assert.equal((await expect("employee", "hr")).employees.find(item => item.id === employee.employeeId).managerId, lead.employeeId);
    const leave = (await sendLeave()).requests.find(item => item.from === leaveDay && item.status === "manager-pending");
    assert.ok(leave);
    assert.equal((await expect("admin", "leaves")).requests.some(item => item.id === leave.id), false);
    await expect("admin", "leaves/action", { id: leave.id, action: "approve", note: "" }, 404);
    await expect("team-lead", "leaves/action", { id: leave.id, action: "approve", note: "" });
    await expect("hr", "leaves/action", { id: leave.id, action: "approve", note: "" });
    assert.equal((await expect("employee", "leaves")).requests.find(item => item.id === leave.id).status, "approved");
    await expect("employee", "leaves/action", { id: leave.id, action: "request-cancellation", note: "Thay đổi kế hoạch công việc." });
    await expect("hr", "leaves/action", { id: leave.id, action: "approve-cancellation", note: "Đã xác nhận lại kế hoạch." });
    assert.equal((await expect("employee", "leaves")).requests.find(item => item.id === leave.id).status, "cancelled");

    const period = now.slice(0, 7);
    if (!(await expect("hr", "hr")).periods.some(item => item.id === period && item.status === "reconciling")) await hrCommand("hr", "openPeriod", [period]);
    if (date.toISOString().slice(0, 10) === now) {
      const session = await expect("employee", "wfh/sessions", { requestId: id, action: "check-in", expectedVersion: 0 });
      const ended = await expect("employee", "wfh/sessions", { requestId: id, action: "check-out", expectedVersion: session.session.version });
      const report = await expect("employee", "wfh/sessions", { requestId: id, action: "submit-report", expectedVersion: ended.session.version, reportText: "Đã hoàn tất phần báo cáo theo kế hoạch." });
      await expect("hr", "wfh/review", { requestId: id, expectedVersion: report.session.version, decision: "confirmed", reason: "Đã đối chiếu báo cáo và thời gian phiên." });
      await hrCommand("team-lead", "punchAttendance", ["check-in", "gps"]);
      assert.ok((await expect("hr", "hr")).selfPunches.some(item => item.employeeId === lead.employeeId && item.date === now));
    } else {
      await hrCommand("employee", "punchAttendance", ["check-in", "gps"], 409);
      await expect("employee", "wfh/sessions", { requestId: id, action: "check-in", expectedVersion: 0 }, 409);
    }
    assert.ok(!(await expect("admin", "hr")).selfPunches.some(item => item.employeeId === employee.employeeId));
    const request = await expect("employee", "staff-requests", { key: randomUUID(), date: leaveDay, type: "Nghỉ việc", detail: "Lý do cá nhân và đã thu xếp bàn giao." }, 201);
    assert.equal(request.approverId, lead.employeeId);
    await expect("team-lead", "staff-requests/decision", { id: request.id, decision: "approved", note: "Đã lên lịch bàn giao." });
    const offboarding = await hrCommand("hr", "createCase", [employee.employeeId, "offboarding", { lastWorkingDay: leaveDay, disableAt: `${leaveDay}T18:00:00+07:00`, sourceType: "employee-request", sourceReference: request.id, reason: request.detail }]);
    assert.ok((await expect("employee", "hr")).cases.some(item => item.id === offboarding.id));
    assert.ok((await expect("admin", "hr")).cases.some(item => item.id === offboarding.id));
    await hrCommand("admin", "completeAccountOffboarding", [offboarding.id, "Đã bàn giao theo checklist."], 409);

    const mail = await expect("team-lead", "communications", { action: "send", key: randomUUID(), to: hr.email, subject: "Bàn giao hồ sơ", body: "Quản lý đã xác nhận hồ sơ và gửi HR." });
    assert.ok((await expect("hr", "communications")).store.mail.some(item => item.id === mail.id));
    assert.ok(!(await expect("employee", "communications")).store.mail.some(item => item.id === mail.id));
    assert.ok((await expect("hr", "communications")).store.mail.some(item => item.id === sentMail.data.id));
    const proof = await expect("employee", "profile", { action: "save-record", kind: "certificates", title: "Chứng chỉ nghiệp vụ", organization: "Demo", detail: "", period: "2026" });
    assert.equal((await expect("employee", "profile")).certificates[0].id, proof.certificates[0].id);
    assert.equal((await expect("hr", "profile")).certificates.length, 0);
    await expect("employee", "profile", { action: "contact", phone: "090 123 4567", address: "Quận 1, TP. Hồ Chí Minh" });
    assert.equal((await expect("hr", "hr")).employees.find(item => item.id === employee.employeeId).phone, "090 123 4567");
    await expect("employee", "notices/read", { ids: [`leave-owner-${leave.id}-cancelled`] });
    assert.equal((await expect("employee", "notices/read")).length, 1);
    assert.equal((await expect("hr", "notices/read")).length, 0);

    const review = await expect("admin", "iam/governance", { action: "create-review", title: "Rà soát phân quyền Nhân sự", reviewerId: accountFor(lead), branch: "HCM-Q1", department: "Nhân sự", dueDate: leaveDay });
    assert.equal((await expect("team-lead", "me")).user.governance.reviews, true);
    const items = (await expect("team-lead", "iam/governance")).accessReviews.find(item => item.id === review.id).items;
    await expect("hr", "iam/governance", { action: "review-item", reviewId: review.id, itemId: items[0].id, decision: "keep", note: "" }, 403);
    for (const item of items) await expect("team-lead", "iam/governance", { action: "review-item", reviewId: review.id, itemId: item.id, decision: "keep", note: "" });
    await expect("team-lead", "iam/governance", { action: "complete-review", reviewId: review.id });
    assert.equal((await expect("admin", "iam/governance")).accessReviews.find(item => item.id === review.id).status, "completed");
    const newestEmployee = (await expect("employee", "me")).user;
    await expect("admin", "iam/grants", { ...grant, mode: "inherit", expectedVersion: newestEmployee.version });
    const delegation = await expect("admin", "iam/governance", { action: "create-delegation", fromId: accountFor(hr), toId: accountFor(employee),
      approverId: accountFor(lead), permissionCode: "reports.view", scope: { type: "company" }, startsAt: now, endsAt: leaveDay, reason: "Hỗ trợ tổng hợp báo cáo trong kỳ." });
    await expect("employee", "iam/governance", { action: "decide-delegation", id: delegation.id, status: "approved" }, 403);
    await expect("team-lead", "iam/governance", { action: "decide-delegation", id: delegation.id, status: "approved" });
    assert.equal((await expect("employee", "reports")).length, 1);
    await expect("admin", "iam/governance", { action: "decide-delegation", id: delegation.id, status: "revoked" });
    await expect("employee", "reports", undefined, 403);

    const newHire = await hrCommand("hr", "createEmployee", [{ name: "Nhân Viên Kiểm Thử", email: "new-hire@example.test", branch: "HCM-Q1", department: "Sản phẩm", position: "Thiết kế", managerId: lead.employeeId, employmentType: "Toàn thời gian", startDate: now, status: "probation", phone: "", address: "" }]);
    const onboarding = await hrCommand("hr", "createCase", [newHire.id, "onboarding"]);
    const provisioned = await expect("admin", "iam/provision", { employeeId: newHire.id }, 201);
    assert.equal((await call("login", null, { email: "new-hire@example.test", password: provisioned.initialPassword })).status, 401);
    await hrCommand("hr", "completeAccountOnboarding", [onboarding.id, provisioned.id, "Kiểm tra hồ sơ và xác nhận."], 403);
    await hrCommand("admin", "completeAccountOnboarding", [onboarding.id, provisioned.id, "Kiểm tra hồ sơ và xác nhận."]);
    const hireLogin = await call("login", null, { email: "new-hire@example.test", password: provisioned.initialPassword });
    assert.equal(hireLogin.status, 200);
    const hireSession = hireLogin.cookie.split(";")[0];
    assert.ok((await expect("hr", "hr")).cases.find(item => item.id === onboarding.id).tasks.find(task => task.id === "account").doneAt);
    await expect("employee", "system/branches", undefined, 403);
    await expect("admin", "system/branches", { action: "update-branch", code: "HCM-Q1", name: "Văn phòng kiểm thử", address: "Quận 1, TP. Hồ Chí Minh" });
    assert.equal((await expect("admin", "system/branches")).branches.find(item => item.code === "HCM-Q1").name, "Văn phòng kiểm thử");
    assert.ok((await expect("admin", "system/audit")).some(item => item.action === "PROVISION_ACCOUNT"));

    const assigned = await hrCommand("hr", "assignProbation", [newHire.id, leaveDay, "product"]);
    const reviewOfHire = (await expect("team-lead", "hr")).probationReviews.find(item => item.id === assigned.id);
    assert.equal(reviewOfHire.employeeId, newHire.id);
    const evidence = "Chưa đáp ứng các tiêu chí đã thống nhất.";
    const assessment = { outcome: "fail", evidence, updatedAt: new Date().toISOString(),
      scores: ["craft", "quality", "delivery", "collaboration"].map(id => ({ id, score: 2, comment: "Cần tiếp tục cải thiện kết quả." })) };
    await hrCommand("team-lead", "evaluateProbation", [reviewOfHire.id, reviewOfHire.version, "fail", evidence, assessment]);
    const evaluated = (await expect("hr", "hr")).probationReviews.find(item => item.id === assigned.id);
    await hrCommand("hr", "decideProbation", [evaluated.id, evaluated.version, "offboard", "Đã đối chiếu kết quả thử việc."]);
    const hireExit = await hrCommand("hr", "createCase", [newHire.id, "offboarding", { lastWorkingDay: leaveDay,
      disableAt: `${leaveDay}T18:00:00+07:00`, sourceType: "employer-decision", sourceReference: evaluated.id, reason: "Chưa đạt kết quả thử việc." }]);
    for (const task of ["documents", "handover", "asset"]) await hrCommand("hr", "completeCaseTask", [hireExit.id, task, "Đã hoàn tất bàn giao hồ sơ."]);
    await hrCommand("admin", "completeAccountOffboarding", [hireExit.id, "Hoàn tất kiểm tra theo lịch."], 409);
    // Advance only the fixture's deadline to exercise the scheduled action without changing server time.
    await transaction(database => { database.operations.hr.cases.find(item => item.id === hireExit.id).disableAt = "2020-01-01T00:00:00Z"; });
    await closeRepository();
    await hrCommand("admin", "completeAccountOffboarding", [hireExit.id, "Hoàn tất kiểm tra theo lịch."]);
    assert.equal((await call("me", hireSession)).status, 401);
    assert.equal((await expect("hr", "hr")).employees.find(item => item.id === newHire.id).status, "inactive");

    const beforeRestart = await call("state", sessions.employee);
    await stop(); await start();
    const afterRestart = await call("state", sessions.employee);
    assert.equal(afterRestart.status, 200); assert.deepEqual(afterRestart.data, beforeRestart.data);
    for (const role of Object.keys(passwords)) {
      const { contracts } = await expect(role, "hr");
      assert.deepEqual(contracts.filter(item => item.id === currentContracts[role].id), [currentContracts[role]]);
    }
    assert.equal((await call("me", sessions.hr)).data.user.role, "hr");
    assert.equal((await call("reports", sessions.employee)).status, 403);
    assert.equal((await call("logout", sessions.hr, {})).status, 200);
    assert.equal((await call("me", sessions.hr)).status, 401);
    assert.equal((await call("me", sessions.employee)).status, 200);
    assert.equal((await call("me", sessions.admin)).status, 200);
    await stop();
    const persisted = await transaction((state) => ({ sessionCount: state.sessions.length, audit: state.audit, tokenFound: state.sessions.some((entry) => Object.values(sessions).some((cookie) => cookie.endsWith(entry.hash))) }));
    assert.equal(persisted.sessionCount, 3); assert.equal(persisted.tokenFound, false);
    assert.equal(persisted.audit.filter((entry) => entry.action === "CHANGE_REPORT_PERMISSION").length, 3);
    assert.equal(persisted.audit.filter((entry) => entry.action === "APPROVE_WFH").length, 1);
  } finally { await stop(); await closeRepository(); rmSync(directory, { recursive: true, force: true }); }
});
