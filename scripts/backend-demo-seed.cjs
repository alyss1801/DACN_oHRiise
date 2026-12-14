/* eslint-disable @typescript-eslint/no-require-imports -- Runs the server-side seed without an HTTP admin backdoor. */
const { randomBytes } = require("node:crypto");
try { process.loadEnvFile(".env.local"); } catch (error) { if (error.code !== "ENOENT") throw error; }
require("./backend-demo-register.cjs");
const { seedBackend } = require("../lib/backend-demo/service.ts");
const { closeRepository } = require("../lib/backend-demo/repository.ts");
const passwords = {
  employee: process.env.DEMO_EMPLOYEE_PASSWORD || randomBytes(15).toString("base64url"),
  "team-lead": process.env.DEMO_TEAM_LEAD_PASSWORD || randomBytes(15).toString("base64url"),
  hr: process.env.DEMO_HR_PASSWORD || randomBytes(15).toString("base64url"),
  admin: process.env.DEMO_ADMIN_PASSWORD || randomBytes(15).toString("base64url"),
};
seedBackend(passwords).then((users) => {
  console.log("Đã seed dataset backend. Lưu mật khẩu mẫu vào nơi riêng, không commit hoặc công khai.");
  for (const user of users) console.log(`${user.role}: ${user.email} | ${passwords[user.role]}`);
}).catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(closeRepository);
