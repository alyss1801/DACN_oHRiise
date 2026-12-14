/* eslint-disable @typescript-eslint/no-require-imports -- Match the existing TypeScript model test loader. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const test = require("node:test");
const ts = require("typescript");
Module._extensions[".ts"] = function loadTs(module, filename) { module._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename); };
const { focusHref, classicHref, normalizeFocusModule, isFocusItemActive, staysInFocusDraft } = require("../components/focus/navigation.ts");

test("Focus keeps shared workspace deep links inside its own route", () => {
  for (const id of ["employees/OH-0001/edit", "approvals/leave/new", "access/assignments/user-1/scope", "access/templates/new", "attendance/ATT-2026-218"]) {
    const url = new URL(focusHref(id), "https://local.example");
    assert.equal(url.pathname, "/focus");
    assert.equal(url.searchParams.get("module"), id);
  }
  assert.equal(focusHref("home"), "/focus");
  assert.equal(focusHref("accounts"), "/focus?module=access%2Fusers");
  assert.equal(normalizeFocusModule("daily-report"), "ai-wfh-session");
  assert.equal(normalizeFocusModule("constructor"), "constructor");
  assert.equal(normalizeFocusModule("toString"), "toString");
  assert.equal(classicHref("access/users"), "/admin/access/users");
  assert.equal(classicHref("employees"), "/?module=employees");
});

test("navigation selects the right parent for IAM, WFH and attendance record links", () => {
  assert.equal(isFocusItemActive("access/users", "access/templates/tpl-hr"), true);
  assert.equal(isFocusItemActive("ai-wfh", "ai-wfh-history"), true);
  assert.equal(isFocusItemActive("employees", "employees/OH-0001/edit"), true);
  assert.equal(isFocusItemActive("employees", "employees-archive"), false);
  assert.equal(isFocusItemActive("attendance-records", "attendance-records/ATT-2026-218"), true);
  assert.equal(isFocusItemActive("attendance-records", "attendance/ATT-2026-218"), true);
  assert.equal(isFocusItemActive("attendance", "attendance/ATT-2026-218"), false);
});

test("draft navigation exemption is limited to the current account or template", () => {
  assert.equal(staysInFocusDraft("access/assignments/u1", "access/assignments/u1/scope", "u1"), true);
  assert.equal(staysInFocusDraft("access/assignments/u1", "access/assignments/u10", "u1"), false);
  assert.equal(staysInFocusDraft("access/templates/t1", "access/templates/t1/permissions", undefined, "t1"), true);
  assert.equal(staysInFocusDraft("access/templates/t1", "access/templates/t2", undefined, "t1"), false);
  assert.equal(staysInFocusDraft("access/templates/new", "access/templates", undefined, "new"), false);
  assert.equal(staysInFocusDraft("access/users", "home"), false);
});
