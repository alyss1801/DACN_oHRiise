"use client";

import { useRef, useState } from "react";
import { Archive, ArrowLeft, FileText, Inbox, MailPlus, RotateCcw, Search, Send, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { useCommunications } from "@/features/communications/communications-context";
import { mailbox } from "@/features/communications/communications-model";
import type { MailMessage } from "@/features/communications/communications-model";
import { FormField, WorkflowDialog } from "@/features/employee/workspace-frame";
import type { MobileMailAction } from "@/lib/backend-demo/types";



const folders = [
  { id: "inbox", label: "Hộp thư đến", icon: Inbox },
  { id: "starred", label: "Gắn sao", icon: Star },
  { id: "sent", label: "Đã gửi", icon: Send },
  { id: "draft", label: "Bản nháp", icon: FileText },
  { id: "archive", label: "Lưu trữ", icon: Archive },
  { id: "trash", label: "Thùng rác", icon: Trash2 },
] as const;
type Folder = (typeof folders)[number]["id"];
const mailTime = (at: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(at));

export function EmailWorkspace({ mobileDemo = false }: { mobileDemo?: boolean }) {
  const { store, account, directory: allRecipients, send, saveDraft, changeMail, error, loading } = useCommunications();
  const peerKey = account.key === "OH-0266" ? "OH-0091" : "OH-0266";
  const directory = mobileDemo ? allRecipients.filter(item => item.key === peerKey) : allRecipients;
  const pairedAddress = allRecipients.find(item => item.key === peerKey)?.address;
  const [folder, setFolder] = useState<Folder>("inbox");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [reading, setReading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const readerRef = useRef<HTMLDivElement>(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [draftId, setDraftId] = useState("");
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [composeError, setComposeError] = useState("");
  const [sending, setSending] = useState(false);
  const all = mailbox(store, account.address, folder);
  const visible = all.filter((item) => `${item.fromName} ${item.to} ${item.subject} ${item.body}`.toLocaleLowerCase("vi").includes(query.toLocaleLowerCase("vi")));
  const selected = visible.find((item) => item.id === selectedId) ?? visible[0];
  const unread = mailbox(store, account.address, "inbox").filter((item) => !item.readBy.includes(account.address)).length;

  function startCompose(message?: MailMessage, mode?: "reply" | "forward" | "draft") {
    setDraftId(mode === "draft" ? message?.id ?? "" : "");
    setRecipient(mode === "draft" ? message?.to ?? "" : mode === "reply" ? message?.from === account.address ? message.to : message?.from ?? "" : pairedAddress ?? "");
    setSubject(mode === "draft" ? message?.subject ?? "" : message ? `${mode === "forward" ? "Fwd:" : "Re:"} ${message.subject.replace(/^(Re:|Fwd:)\s*/i, "")}` : "");
    setBody(mode === "draft" ? message?.body ?? "" : mode === "forward" ? `\n\n----------\n${message?.fromName}: ${message?.body ?? ""}` : "");
    setComposeError("");
    setComposeOpen(true);
  }
  function openMessage(message: MailMessage) {
    setSelectedId(message.id);
    if (message.draftOwner) { startCompose(message, "draft"); return; }
    setReading(true);
    requestAnimationFrame(() => {
      if (backRef.current?.offsetParent) readerRef.current?.focus({ preventScroll: true });
    });
    if (message.to === account.address && !message.readBy.includes(account.address)) void changeMessage(message.id, "read");
  }
  function showMessageList() {
    setReading(false);
    requestAnimationFrame(() => {
      const list = listRef.current;
      const activeMessage = list?.querySelector<HTMLButtonElement>("button.is-active");
      (activeMessage ?? list)?.focus({ preventScroll: true });
    });
  }
  async function changeMessage(id: string, action: MobileMailAction) {
    try {
      const result = await changeMail(id, action);
      if (!result.ok) throw new Error(result.error);
      return true;
    } catch (cause) {
      toast.error((cause as Error).message);
      return false;
    }
  }
  async function updateMessage(id: string, action: Exclude<MobileMailAction, "read">) {
    if (!await changeMessage(id, action)) return;
    if (action !== "star") {
      setSelectedId("");
      setReading(false);
    }
  }
  async function submit() {
    if (sending) return;
    setComposeError("");
    const to = recipient.trim().toLowerCase();
    setSending(true);
    try {
      if (mobileDemo && to !== pairedAddress) throw new Error("Chọn tài khoản nhận thư.");
      const result = await send({ to, subject, body, draftId: draftId || undefined });
      if (!result.ok) throw new Error(result.error);
      const { id } = result;
      setComposeOpen(false); setDraftId(""); setFolder("sent"); setSelectedId(id);
      toast.success("Đã gửi thư.");
    } catch (cause) {
      setComposeError((cause as Error).message);
    } finally {
      setSending(false);
    }
  }
  async function keepDraft() {
    const result = await saveDraft({ to: recipient, subject, body, draftId: draftId || undefined });
    if (!result.ok) { setComposeError(result.error); return; }
    setComposeOpen(false); setFolder("draft"); setSelectedId(result.id); setDraftId(""); setReading(false);
    toast.success("Đã lưu bản nháp.");
  }
  return (
    <div className="email-app">
      <section className="mail-shell" data-reading={Boolean(reading && selected)} aria-label="Hộp thư">
        <aside className="mailbox-sidebar">
          <button className="primary-button mail-compose" onClick={() => startCompose()}><MailPlus size={16} /> Soạn thư</button>
          <nav aria-label="Thư mục email">
            {folders.map((item) => {
              const Icon = item.icon;
              const count = item.id === "inbox" ? unread : item.id === "draft" ? mailbox(store, account.address, "draft").length : 0;
              return <button className={folder === item.id ? "is-active" : ""} aria-current={folder === item.id ? "page" : undefined} key={item.id} onClick={() => {
                setFolder(item.id); setSelectedId(""); setReading(false);
              }}><Icon size={16} /><span>{item.label}</span>{count > 0 && <b>{count}</b>}</button>;
            })}
          </nav>
        </aside>
        <div className="message-column">
          <label className="mail-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm thư" aria-label="Tìm thư" /></label>
          <div className="message-list" key={folder} ref={listRef} tabIndex={0} role="region" aria-label="Danh sách thư">
            {visible.length ? visible.map((message) => (
              <button className={`${selected?.id === message.id ? "is-active" : ""}${message.to === account.address && !message.readBy.includes(account.address) ? " is-unread" : ""}`} key={message.id} onClick={() => openMessage(message)}>
                <span className="avatar avatar-sm">{message.fromName.split(" ").slice(-2).map((word) => word[0]).join("").toUpperCase()}</span>
                <div>
                  <p><strong>{folder === "sent" ? directory.find((item) => item.address === message.to)?.name ?? message.to : message.fromName}</strong><time>{mailTime(message.at)}</time></p>
                  <h3>{message.subject || "(Chưa có tiêu đề)"}</h3>
                  <small>{message.body || "Bản nháp"}</small>
                </div>
                <Star className={message.starredBy.includes(account.address) ? "is-starred" : ""} size={15} onClick={(event) => { event.stopPropagation(); updateMessage(message.id, "star"); }} />
              </button>
            )) : (
              <div className="mail-empty">
                <strong>{query.trim() ? "Không tìm thấy thư phù hợp" : loading ? "Đang tải hộp thư…" : "Chưa có thư"}</strong>
                {error && <small role="status">{error}</small>}
                {query.trim() && <button className="secondary-button" onClick={() => setQuery("")}>Xóa tìm kiếm</button>}
              </div>
            )}
          </div>
        </div>
        <article className="thread-view" aria-label="Thư đang đọc">
          {selected ? <>
            <div className="thread-toolbar">
              <button className="thread-back" ref={backRef} aria-label="Về danh sách thư" onClick={showMessageList}><ArrowLeft size={18} /></button>
              <div>
                {folder === "trash" ? <button aria-label="Khôi phục thư" onClick={() => updateMessage(selected.id, "restore")}><RotateCcw size={16} /></button> : <>
                  {folder === "archive" ? <button aria-label="Bỏ lưu trữ" onClick={() => updateMessage(selected.id, "unarchive")}><RotateCcw size={16} /></button> : folder !== "draft" && <button aria-label="Lưu trữ" onClick={() => updateMessage(selected.id, "archive")}><Archive size={16} /></button>}
                  <button aria-label="Chuyển vào thùng rác" onClick={() => updateMessage(selected.id, "trash")}><Trash2 size={16} /></button>
                </>}
              </div>
            </div>
            <div className="thread-scroll" key={selected.id} ref={readerRef} tabIndex={0} role="region" aria-label="Nội dung thư">
              <header>
                <span className="eyebrow">{mailTime(selected.at)}</span>
                <h2>{selected.subject || "(Chưa có tiêu đề)"}</h2>
                <div>
                  <span className="avatar">{selected.fromName.split(" ").slice(-2).map((word) => word[0]).join("").toUpperCase()}</span>
                  <p><strong>{selected.fromName}</strong><small>{selected.from} → {selected.to || "Chưa chọn người nhận"}</small></p>
                </div>
              </header>
              <div className="message-body"><p>{selected.body || "Chưa có nội dung."}</p></div>
            </div>
            {folder !== "draft" && folder !== "trash" && <div className="thread-reply">
              {!selected.announcementId && <button className="secondary-button" onClick={() => startCompose(selected, "reply")}>Trả lời</button>}
              <button className="text-button inline" onClick={() => startCompose(selected, "forward")}>Chuyển tiếp</button>
            </div>}
            {folder === "draft" && <div className="thread-reply"><button className="secondary-button" onClick={() => startCompose(selected, "draft")}>Tiếp tục soạn</button></div>}
          </> : <div className="mail-empty"><strong>Chọn một email để đọc</strong></div>}
        </article>
      </section>
      <WorkflowDialog open={composeOpen} onOpenChange={(open) => { if (!sending) setComposeOpen(open); }} title="Soạn email" description="Gửi thư đến người nhận trong danh bạ nội bộ."
        footer={<><button className="secondary-button" disabled={sending} onClick={keepDraft}>Lưu nháp</button><button className="primary-button" disabled={sending || mobileDemo && !pairedAddress} onClick={submit}><Send size={15} /> {sending ? "Đang gửi…" : "Gửi"}</button></>}>
        <div className="form-grid">
          {composeError && <p className="backend-alert error" role="alert">{composeError}</p>}
          <FormField label="Người nhận" required>
            {mobileDemo ? <select value={recipient} disabled={sending || !pairedAddress} onChange={(event) => setRecipient(event.target.value)}>
              <option value="">Chọn người nhận</option>
              {directory.map(item => <option key={item.key} value={item.address}>{item.name}</option>)}
            </select> : <><input type="email" list="mail-directory" disabled={sending} value={recipient} onChange={(event) => setRecipient(event.target.value)} placeholder="ten@ohriise.vn" />
            <datalist id="mail-directory">{directory.filter((item) => item.address !== account.address).map((item) => <option key={item.key} value={item.address}>{item.name}</option>)}</datalist></>}
          </FormField>
          <FormField label="Tiêu đề" required><input value={subject} disabled={sending} maxLength={120} onChange={(event) => setSubject(event.target.value)} /></FormField>
          <FormField label="Nội dung" required><textarea className="mail-compose-body" value={body} disabled={sending} maxLength={3000} onChange={(event) => setBody(event.target.value)} placeholder="Nhập nội dung email" /></FormField>
        </div>
      </WorkflowDialog>
    </div>
  );
}
