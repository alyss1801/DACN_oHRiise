import { z } from "zod";
import { channelsFor, changeMail, publishAnnouncement, saveMailDraft, sendMail } from "../../features/communications/communications-model";
import { backendHrProfile } from "./hr-operations";
import { operationsFor } from "./operations";
import { actor, DemoError } from "./service";
import { transaction } from "./repository";
import type { DemoDatabase, StoredUser } from "./types";

const id = z.string().min(1).max(160);
const key = z.string().uuid();
const compose = z.object({ to: z.string().trim().max(200), subject: z.string().max(120), body: z.string().max(3000), draftId: id.optional(), key });
export const communicationSchema = z.discriminatedUnion("action", [
  compose.extend({ action: z.enum(["send", "draft"]) }).strict(),
  z.object({ action: z.literal("change"), id, change: z.enum(["read", "star", "archive", "unarchive", "trash", "restore"]) }).strict(),
  z.object({ action: z.literal("publish"), key, channelId: id, title: z.string().max(120), body: z.string().max(3000), emailCopy: z.boolean() }).strict(),
]);

function mailContext(state: DemoDatabase, user: StoredUser) {
  const ops = operationsFor(state);
  const session = backendHrProfile(state, user);
  const account = { key: user.employeeId, name: user.name, address: user.email.toLowerCase(), initials: user.account.initials };
  const directory = state.users.filter(item => item.account.status === "active").map(item => ({
    key: item.employeeId, name: item.name, address: item.email.toLowerCase(), initials: item.account.initials,
  }));
  const channels = channelsFor(session, ops.hr.employees);
  return { ops, session, account, directory, channels };
}

function snapshot(state: DemoDatabase, user: StoredUser) {
  const { ops, account, directory, channels } = mailContext(state, user);
  const messages = ops.communications.mail.filter(item => item.draftOwner ? item.draftOwner === account.address : item.to === account.address || item.from === account.address);
  const announcements = ops.communications.announcements.filter(item => item.actorKey === account.key || item.recipientKeys.includes(account.key));
  return { store: { version: 1 as const, mail: messages, announcements }, account, directory, channels };
}

export async function readCommunications(token: string) {
  return transaction(state => snapshot(state, actor(state, token)));
}

export async function runCommunication(token: string, input: z.infer<typeof communicationSchema>) {
  return transaction(state => {
    const user = actor(state, token);
    const { ops, session, account, directory, channels } = mailContext(state, user);
    const store = ops.communications;
    const at = new Date().toISOString();
    let result;
    switch (input.action) {
      case "send": {
        const id = `MAIL-${user.id}-${input.key}`;
        const previous = store.mail.find(item => item.id === id && item.from === account.address && !item.draftOwner);
        if (previous) {
          if (previous.to !== input.to.toLowerCase() || previous.subject !== input.subject.trim() || previous.body !== input.body.trim()) throw new DemoError(409, "Lần gửi trước có nội dung khác.");
          return { ...snapshot(state, user), id };
        }
        if (input.draftId && !store.mail.some(item => item.id === input.draftId && item.draftOwner === account.address)) throw new DemoError(409, "Bản nháp không còn thuộc hộp thư.");
        result = sendMail({ ...store, mail: store.mail.filter(item => item.id !== input.draftId) }, account, directory, { ...input, draftId: undefined, id, at });
        break;
      }
      case "draft":
        result = saveMailDraft(store, account, { ...input, id: `DRAFT-${user.id}-${input.key}`, at });
        break;
      case "change":
        result = changeMail(store, account, input.id, input.change);
        break;
      case "publish": {
        const channel = channels.find(item => item.id === input.channelId);
        if (!channel) throw new DemoError(404, "Kênh không thuộc phạm vi tài khoản.");
        const id = `ANN-${user.id}-${input.key}`;
        if (store.announcements.some(item => item.id === id)) return { ...snapshot(state, user), id };
        result = publishAnnouncement(store, session, account, channel, directory, { ...input, id, at });
        break;
      }
    }
    if (!result?.ok) throw new DemoError(422, result?.error ?? "Không thể lưu thao tác.");
    ops.communications = result.store;
    return { ...snapshot(state, user), id: result.id };
  });
}
