/* eslint-disable @typescript-eslint/no-require-imports -- Pure contract transition test. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
Module._extensions[".ts"] = function loadTs(module, filename) { module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename); };
const { contractSecondsRemaining, effectiveContractStatus, hasVerifiedActiveContract, recordPaperSignature, verifyPaperSignature } = require("../features/hr/contract-model.ts");

test("paper signature is evidence-backed and verification does not activate a future contract", () => {
  const draft = { id: "HD-1", employeeId: "OH-1", type: "Xác định thời hạn", startsAt: "2026-11-01", endsAt: "2027-10-31", status: "draft", document: "missing", ownerId: "OH-HR", version: 1, note: "Demo" };
  assert.equal(recordPaperSignature(draft, "short", "2026-10-20T09:00:00Z"), null);
  const signed = recordPaperSignature(draft, "Biên bản giấy BB-001", "2026-10-20T09:00:00Z");
  assert.equal(signed.document, "paper-signed");
  assert.equal(recordPaperSignature(signed, "Biên bản giấy BB-001", "2026-10-20T09:00:00Z"), null);
  const verified = verifyPaperSignature(signed, "HR Tổng", "Đối chiếu bản gốc BB-001", "2026-10-21T09:00:00Z", "2026-10-21");
  assert.equal(verified.status, "scheduled");
  assert.equal(effectiveContractStatus(verified, "2026-11-01"), "active");
  assert.equal(effectiveContractStatus(verified, "2027-11-01"), "expired");
  assert.equal(verifyPaperSignature(verified, "HR Tổng", "Đối chiếu bản gốc BB-001", "2026-10-21T09:00:00Z", "2026-10-21"), null);
});

test("demo contract counts down through the last day in Vietnam and cannot complete signature checks", () => {
  const contract = { id: "HD-DEMO-OH-1", employeeId: "OH-1", startsAt: "2026-12-14", endsAt: "2026-12-31", document: "demo" };
  assert.equal(effectiveContractStatus(contract, "2026-12-31"), "active");
  assert.equal(contractSecondsRemaining(contract.endsAt, new Date("2026-12-31T23:59:59.500+07:00")), 1);
  assert.equal(contractSecondsRemaining(contract.endsAt, new Date("2027-01-01T00:00:00+07:00")), 0);
  assert.equal(contractSecondsRemaining(contract.endsAt, new Date("2027-01-02T00:00:00+07:00")), 0);
  assert.equal(effectiveContractStatus(contract, "2027-01-01"), "expired");
  assert.equal(contractSecondsRemaining(null, new Date("2026-12-31T12:00:00+07:00")), null);
  assert.equal(hasVerifiedActiveContract([contract], contract.employeeId, "2026-12-31"), false);
  assert.equal(recordPaperSignature(contract, "Tham chiếu đủ ký tự", "2026-12-31T09:00:00Z"), null);
});
