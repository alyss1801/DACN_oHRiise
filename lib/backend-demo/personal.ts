import { randomUUID } from "node:crypto";
import { z } from "zod";
import { operationsFor } from "./operations";
import { transaction } from "./repository";
import { actor, audit, DemoError, requireCode } from "./service";
import type { DemoDatabase, PersonalProfile, StoredUser } from "./types";

const id = z.string().min(1).max(200);
const kind = z.enum(["education", "certificates"]);
export const profileCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("contact"), phone: z.string().trim().min(6).max(35), address: z.string().trim().min(1).max(500) }).strict(),
  z.object({ action: z.literal("save-record"), kind, id: id.optional(), title: z.string().trim().min(1).max(200), organization: z.string().trim().min(1).max(200), detail: z.string().trim().max(500), period: z.string().trim().max(100) }).strict(),
  z.object({ action: z.literal("remove-record"), kind, id }).strict(),
  z.object({ action: z.literal("avatar"), data: z.string().max(13000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/) }).strict(),
]);
export const receiptCommand = z.object({ ids: z.array(id).min(1).max(200) }).strict();

function profile(state: DemoDatabase, user: StoredUser) {
  const ops = operationsFor(state);
  const person = ops.hr.employees.find(item => item.id === user.employeeId);
  if (!person) throw new DemoError(404, "Không tìm thấy hồ sơ cá nhân.");
  const saved = ops.profiles?.[user.id];
  const value: PersonalProfile = { ...saved, contact: { phone: person.phone, address: person.address }, education: saved?.education ?? [], certificates: saved?.certificates ?? [] };
  return { person, ops, value };
}

export async function readProfile(token: string) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "employee.self.read");
    return profile(state, user).value;
  });
}

export async function changeProfile(token: string, input: z.infer<typeof profileCommand>) {
  return transaction(state => {
    const user = actor(state, token);
    requireCode(state, user, "employee.self.read");
    const { person, ops, value } = profile(state, user);
    if (input.action === "contact") {
      value.contact = { phone: input.phone, address: input.address };
      Object.assign(person, value.contact);
    } else if (input.action === "avatar") {
      value.avatar = input.data;
    } else {
      const records = value[input.kind];
      const index = records.findIndex(item => item.id === input.id);
      if (input.id && index < 0) throw new DemoError(404, "Không tìm thấy mục hồ sơ.");
      if (input.action === "remove-record") records.splice(index, 1);
      else {
        const { title, organization, detail, period } = input;
        const record = { id: input.id ?? randomUUID(), title, organization, detail, period };
        if (index >= 0) records[index] = record;
        else {
          if (records.length >= 100) throw new DemoError(409, "Hồ sơ đã đạt giới hạn số mục.");
          records.push(record);
        }
      }
    }
    (ops.profiles ??= {})[user.id] = value;
    audit(state, user, "UPDATE_SELF_PROFILE", user.employeeId, input.action);
    return value;
  });
}

export async function noticeReceipts(token: string, ids?: string[]) {
  return transaction(state => {
    const user = actor(state, token);
    const ops = operationsFor(state);
    const existing = ops.noticeReceipts?.[user.id] ?? [];
    if (!ids) return existing;
    const next = [...new Set([...existing, ...ids])].slice(-3000);
    (ops.noticeReceipts ??= {})[user.id] = next;
    return next;
  });
}
