/* eslint-disable @typescript-eslint/no-require-imports -- Exercise the real project models without an extra runtime. */
const test = require("node:test");
const assert = require("node:assert/strict");
require("../scripts/backend-demo-register.cjs");
const { simulateWorkflow, workflowErrors } = require("../lib/workflow-designer/model.ts");
const { generateWorkflow } = require("../lib/workflow-designer/provider.ts");
const training = "Nhân viên yêu cầu đào tạo, HR rà soát. Nếu chi phí trên 5 triệu đồng thì kế toán duyệt, ngược lại hoàn tất.";
test("Vietnamese training and travel produce distinct editable graphs with explicit branches", () => {
  const draft = simulateWorkflow(training);
  assert.deepEqual(workflowErrors(draft), []);
  const gate = draft.steps.find((step) => step.kind === "condition");
  assert.match(gate.condition, /5 triệu/); assert.notEqual(gate.yes, gate.no);
  assert.equal(draft.steps.find((step) => step.id === gate.yes).role, "Kế toán");
  const travel = simulateWorkflow("Nhân viên xin công tác, trưởng phòng duyệt, kế toán kiểm tra và Giám đốc xác nhận.");
  assert.match(travel.name, /công tác/); assert.ok(travel.steps.some((step) => step.role === "Giám đốc")); assert.deepEqual(workflowErrors(travel), []);
  const simple = simulateWorkflow("Nhân viên gửi đề nghị mua sắm, quản lý xem xét và hoàn tất.");
  assert.ok(!simple.steps.some((step) => step.kind === "condition"));
  draft.steps[0].name = "Tiếp nhận nhu cầu đào tạo"; assert.deepEqual(workflowErrors(draft), []);
});
test("validation blocks dangling branches, missing roles, duplicate IDs, unreachable steps, cycles and wrong order", () => {
  for (const mutate of [
    (w) => { w.steps[0].next = "missing"; },
    (w) => { w.steps[0].role = ""; },
    (w) => { w.steps[1].id = w.steps[0].id; },
    (w) => { w.steps[0].next = w.steps.at(-1).id; },
    (w) => { w.steps[1].next = w.steps[0].id; },
    (w) => { w.steps.find((s) => s.kind === "condition").no = ""; },
  ]) { const w = simulateWorkflow(training); mutate(w); assert.ok(workflowErrors(w).length); }
});
test("Gemini adapter uses structured output, rejects provider failures and never silently simulates", async () => {
  const key = process.env.GEMINI_API_KEY;
  try {
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(generateWorkflow(training, "gemini"), /chưa được cấu hình/);
    process.env.GEMINI_API_KEY = "test-only-not-a-real-key";
    const transport = async (url, options) => {
      assert.match(String(url), /:generateContent$/); assert.equal(options.method, "POST");
      const payload = JSON.parse(options.body);
      assert.equal(payload.generationConfig.responseMimeType, "application/json");
      assert.ok(payload.generationConfig.responseJsonSchema.properties.steps);
      assert.ok(!options.body.includes(process.env.GEMINI_API_KEY));
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(simulateWorkflow(training)) }] } }] });
    };
    const result = await generateWorkflow(training, "gemini", transport);
    assert.equal(result.mode, "gemini"); assert.ok(result.model);
    await assert.rejects(generateWorkflow(training, "gemini", async () => new Response("provider secret must not escape", { status: 429 })), /quota/);
    await assert.rejects(generateWorkflow(training, "gemini", async () => { throw Error("secret"); }), /Không kết nối/);
    await assert.rejects(generateWorkflow(training, "gemini", async () => Response.json({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "{}" }] } }] })), /cấu trúc hợp lệ/);
    const bad = simulateWorkflow(training); bad.steps[0].next = "unknown";
    await assert.rejects(generateWorkflow(training, "gemini", async () => Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: JSON.stringify(bad) }] } }] })), /cấu trúc hợp lệ/);
    assert.equal((await generateWorkflow(training, "simulation")).mode, "simulation");
  } finally { if (key === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = key; }
});
