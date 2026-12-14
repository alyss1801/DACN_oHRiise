import { randomUUID } from "node:crypto";
import { z } from "zod";
import { operationsFor } from "./operations";
import { transaction } from "./repository";
import { actor, audit, DemoError, requireCode } from "./service";
import type { BranchRegistry } from "./types";

const code = z.string().trim().min(1).max(50);
const name = z.string().trim().min(3).max(200);
export const branchCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("update-branch"), code, name, address: z.string().trim().min(5).max(500) }).strict(),
  z.object({ action: z.literal("add-location"), branch: code, name, latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radius: z.number().positive().max(5000), effectiveAt: z.string().date() }).strict(),
  z.object({ action: z.literal("set-location-status"), id: z.string().max(120), status: z.enum(["active", "inactive"]) }).strict(),
]);

function defaultRegistry(): BranchRegistry {
  return { version: 1, branches: ["HCM-Q1", "HCM-TD", "HN-CG"].map(code => ({ code, name: `Văn phòng ${code}`, address: "Chưa cấu hình địa chỉ", timezone: "Asia/Ho_Chi_Minh", status: "active" })), locations: [] };
}

export async function readBranches(token: string) {
  return transaction(state => {
    requireCode(state, actor(state, token), "admin.system.configure");
    return state.branches ?? defaultRegistry();
  });
}

export async function changeBranches(token: string, input: z.infer<typeof branchCommand>) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "admin.system.configure");
    const registry = state.branches ??= defaultRegistry();
    const hr = operationsFor(state).hr;
    const hasBranch = (branch: string) => hr.employees.some(item => item.branch === branch) || hr.organization.departments.some(item => item.branch === branch);
    if (input.action === "update-branch") {
      if (!hasBranch(input.code)) throw new DemoError(404, "Không tìm thấy chi nhánh trong cơ cấu.");
      const { code, name, address } = input;
      const branch = registry.branches.find(item => item.code === code);
      if (branch) Object.assign(branch, { name, address });
      else registry.branches.push({ code, name, address, timezone: "Asia/Ho_Chi_Minh", status: "active" });
      audit(state, user, "UPDATE_BRANCH", code, name);
    } else if (input.action === "add-location") {
      if (!hasBranch(input.branch)) throw new DemoError(404, "Không tìm thấy chi nhánh trong cơ cấu.");
      const { action: _action, ...payload } = input; void _action;
      const id = `LOC-${randomUUID()}`;
      registry.locations.unshift({ ...payload, id, status: "active" });
      audit(state, user, "ADD_ATTENDANCE_LOCATION", id, input.name);
    } else {
      const location = registry.locations.find(item => item.id === input.id);
      if (!location) throw new DemoError(404, "Không tìm thấy địa điểm.");
      if (location.status !== input.status) audit(state, user, "SET_ATTENDANCE_LOCATION_STATUS", input.id, location.name, location.status, input.status);
      location.status = input.status;
    }
    return registry;
  });
}
