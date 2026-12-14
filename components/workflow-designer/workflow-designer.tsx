"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, GitBranch, ListChecks, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import { FormField, StatusPill, WorkflowDialog } from "@/features/employee/workspace-frame";
import { workflowErrors, type WorkflowDraft, type WorkflowStep } from "@/lib/workflow-designer/model";
import { briefFields, buildWorkflowPrompt, emptyBrief, handoverBrief, handoverPrompt, handoverWorkflow, readStepDetail, readWorkflowPrompt, writeStepDetail, type WorkflowBrief } from "./workflow-brief";
import "./workflow-designer.css";

type Provider = { configured: boolean; model: string };
type DesignerData = { drafts: WorkflowDraft[]; provider: Provider };
type Mode = WorkflowDraft["mode"];
const kinds = { task: "Tác vụ", approval: "Xem xét / phê duyệt", condition: "Điều kiện", end: "Kết thúc" };
const knownRoles = new Set(["HR", "IT", "System Admin", "Nhân viên", "Quản lý trực tiếp", "Team Lead"]);
const otherExamples = [
  { label: "Tiếp nhận kỹ sư", description: "HR xác nhận hồ sơ và ngày bắt đầu. Quản lý chọn người hướng dẫn. Nếu làm từ xa thì IT rà soát kế hoạch truy cập, nếu không thì HR xác nhận lịch đón tại văn phòng." },
  { label: "Đào tạo", description: "Nhân viên gửi yêu cầu đào tạo, quản lý trực tiếp duyệt rồi HR kiểm tra. Nếu chi phí trên 5 triệu đồng thì thêm kế toán duyệt, ngược lại hoàn tất." },
  { label: "Công tác", description: "Nhân viên gửi đề nghị công tác, trưởng phòng duyệt. Nếu chi phí vượt ngân sách thì kế toán xem xét, sau đó Giám đốc xác nhận." },
];

async function request<T>(path: string, body?: unknown): Promise<T> {
  try {
    const response = await fetch(`/api/backend/workflows${path}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(45_000),
      method: body === undefined ? "GET" : "POST",
      ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error ?? "Không thể xử lý bản nháp."), { status: response.status });
    return data;
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") throw new Error("Hết thời gian chờ. Kiểm tra bản lưu trước khi thử tạo lại.");
    throw error;
  }
}

export function WorkflowDesigner() {
  const [description, setDescription] = useState("");
  const [brief, setBrief] = useState<WorkflowBrief>(emptyBrief);
  const [draft, setDraft] = useState<WorkflowDraft | null>(null);
  const [drafts, setDrafts] = useState<WorkflowDraft[]>([]);
  const [selected, setSelected] = useState(0);
  const [operation, setOperation] = useState<"generate" | "save" | "confirm" | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [access, setAccess] = useState(0);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [pane, setPane] = useState<"write" | "saved">("write");
  const [mode, setMode] = useState<Mode>("simulation");
  const [provider, setProvider] = useState<Provider>({ configured: false, model: "" });
  const [preview, setPreview] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<WorkflowDraft | null>(null);
  const [guided, setGuided] = useState(false);
  const busy = operation !== null;

  useEffect(() => {
    let current = true;
    request<DesignerData>("").then((data) => {
      if (current) { setDrafts(data.drafts); setProvider(data.provider); setAccess(200); }
    }).catch((cause) => {
      if (current) { setError(cause.message); setAccess(cause.status ?? 500); }
    });
    return () => { current = false; };
  }, [loadAttempt]);

  const prompt = buildWorkflowPrompt(description, brief);
  const errors = draft ? workflowErrors(draft.workflow) : [];
  const step = draft?.workflow.steps[selected];
  const draftBrief = draft ? readWorkflowPrompt(draft.prompt).brief : emptyBrief;
  const visibleDrafts = drafts.filter((item) => (!status || status === item.status) && `${item.workflow.name} ${item.prompt}`.toLocaleLowerCase("vi").includes(query.trim().toLocaleLowerCase("vi")));
  const unresolvedRoles = draft ? [...new Set(draft.workflow.steps.filter((item) => !knownRoles.has(item.role)).map((item) => item.role || "Chưa có tên"))] : [];
  const missingDetails = briefFields.filter(({ key }) => !draftBrief[key]);
  const title = (id: string) => draft?.workflow.steps.find((item) => item.id === id)?.name ?? "Chưa chọn đích";

  function reportError(cause: unknown) {
    const failure = cause as Error & { status?: number };
    setError(failure.message);
    setConflict(failure.status === 409);
    if (failure.status === 401 || failure.status === 403) setAccess(failure.status);
  }

  function useExample() {
    setDescription(handoverPrompt);
    setBrief(handoverBrief);
    setGuided(true);
  }

  function openDraft(item: WorkflowDraft) {
    const fields = readWorkflowPrompt(item.prompt);
    setDraft(item);
    setDescription(fields.description);
    setBrief(fields.brief);
    setMode(item.mode);
    setGuided(false);
    setSelected(0);
    setPane("write");
    setDirty(false);
    setError("");
    setConflict(false);
    setLatest(null);
    setNotice("");
  }

  function change(workflow: WorkflowDraft["workflow"]) {
    if (!draft) return;
    setDraft({ ...draft, workflow, status: "draft" });
    setDirty(true);
    setReviewed(false);
    setNotice("");
  }

  function patchStep(patch: Partial<WorkflowStep>) {
    if (draft) change({ ...draft.workflow, steps: draft.workflow.steps.map((item, index) => index === selected ? { ...item, ...patch } : item) });
  }

  async function generate() {
    setOperation("generate");
    setError("");
    setConflict(false);
    setNotice("");
    try {
      const next = await request<WorkflowDraft>("/generate", { prompt, mode });
      const useGuided = guided && mode === "simulation";
      setDraft(useGuided ? { ...next, workflow: handoverWorkflow(brief) } : next);
      setDrafts((items) => [next, ...items.filter((item) => item.id !== next.id)]);
      setSelected(0);
      setDirty(useGuided);
      setReviewed(false);
      setNotice(useGuided ? "Đã nạp mẫu bàn giao để rà soát. Lưu bản nháp để ghi các bước mẫu." : "Đã tạo bản nháp. Kiểm tra bước, vai trò và điều kiện trước khi xác nhận.");
    } catch (cause) { reportError(cause); }
    finally { setOperation(null); }
  }

  async function save(confirm: boolean) {
    if (!draft) return;
    setOperation(confirm ? "confirm" : "save");
    setError("");
    setConflict(false);
    setNotice("");
    try {
      const next = await request<WorkflowDraft>(`/${draft.id}`, { workflow: draft.workflow, expectedVersion: draft.version, confirm });
      setDraft(next);
      setDrafts((items) => items.map((item) => item.id === next.id ? next : item));
      setDirty(false);
      setPreview(false);
      setNotice(confirm ? "Đã xác nhận thiết kế demo. Bản lưu có trạng thái Đã xác nhận." : "Đã lưu bản nháp.");
    } catch (cause) { reportError(cause); }
    finally { setOperation(null); }
  }

  async function readLatest() {
    try {
      const data = await request<DesignerData>("");
      const version = data.drafts.find((item) => item.id === draft?.id);
      if (!version) { setError("Không thấy bản nháp này trong bản lưu của bạn."); return; }
      setDrafts(data.drafts);
      setLatest(version);
      setPreview(false);
    } catch (cause) { reportError(cause); }
  }

  function addStep() {
    if (!draft) return;
    const added: WorkflowStep = { id: `s${crypto.randomUUID().slice(0, 8)}`, name: "Bước bổ sung", role: "HR", kind: "task", detail: "", next: "", condition: "", yes: "", no: "" };
    change({ ...draft.workflow, steps: [...draft.workflow.steps, added] });
    setSelected(draft.workflow.steps.length);
  }

  function moveStep(offset: -1 | 1) {
    if (!draft) return;
    const steps = [...draft.workflow.steps];
    [steps[selected], steps[selected + offset]] = [steps[selected + offset], steps[selected]];
    change({ ...draft.workflow, steps });
    setSelected(selected + offset);
  }

  function removeStep() {
    if (!draft || !step) return;
    const id = step.id;
    const steps = draft.workflow.steps.filter((item) => item.id !== id).map((item) => ({
      ...item, next: item.next === id ? "" : item.next, yes: item.yes === id ? "" : item.yes, no: item.no === id ? "" : item.no,
    }));
    change({ ...draft.workflow, steps });
    setSelected(Math.min(selected, steps.length - 1));
  }

  return (
    <section className="workflow-designer" aria-label="AI thiết kế quy trình nhân sự">
      <div className="workflow-overview">
        <p>Soạn, rà soát và lưu bản thiết kế quy trình nhân sự.</p>
        {access === 200 && <StatusPill tone={provider.configured ? "blue" : "neutral"}>{provider.configured ? "Có thể dùng Gemini" : "Có thể dùng mô phỏng"}</StatusPill>}
      </div>
      {error && <div className="workflow-error" role="alert">{error}{conflict && <button className="secondary-button" onClick={() => void readLatest()}>Xem phiên bản mới</button>}</div>}
      {notice && <p className="workflow-notice" role="status">{notice}</p>}
      {access !== 200 ? (
        <section className="panel workflow-access" aria-busy={access === 0}>
          <h2>{access === 0 ? "Đang tải trình thiết kế…" : access === 401 ? "Phiên đăng nhập đã hết" : access === 403 ? "Bạn chưa được cấp quyền thiết kế" : "Không thể tải bản lưu"}</h2>
          {access !== 0 && <button className="secondary-button" onClick={() => { setAccess(0); setError(""); setLoadAttempt((attempt) => attempt + 1); }}>Thử lại</button>}
        </section>
      ) : <>
        <nav className="segment-control workflow-tabs" aria-label="Chế độ thiết kế">
          <button aria-pressed={pane === "write"} onClick={() => setPane("write")}>Tạo với AI</button>
          <button aria-pressed={pane === "saved"} onClick={() => setPane("saved")}>Bản lưu của tôi <b>{drafts.length}</b></button>
        </nav>
        {pane === "saved" ? (
          <section className="panel workflow-library">
            <div className="workflow-filters"><label className="workflow-search"><Search size={16} aria-hidden="true" /><input aria-label="Tìm quy trình" placeholder="Tìm theo tên hoặc mô tả" value={query} onChange={(event) => setQuery(event.target.value)} /></label><select aria-label="Trạng thái quy trình" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">Mọi trạng thái</option><option value="draft">Bản nháp</option><option value="confirmed-demo">Đã xác nhận demo</option></select></div>
            {visibleDrafts.map((item) => <button className="workflow-library-row" key={item.id} disabled={busy} onClick={() => { if (dirty) { setError("Lưu bản đang chỉnh trước khi mở bản khác."); return; } openDraft(item); }}><span><strong>{item.workflow.name}</strong><small>{item.workflow.steps.length} bước · Phiên bản {item.version}</small></span><StatusPill tone={item.status === "confirmed-demo" ? "success" : "neutral"}>{item.status === "confirmed-demo" ? "Đã xác nhận" : "Bản nháp"}</StatusPill><ArrowRight size={16} /></button>)}
            {!visibleDrafts.length && <p className="workflow-library-empty">{drafts.length ? "Không có bản lưu phù hợp với bộ lọc." : "Bạn chưa có bản lưu."}</p>}
          </section>
        ) : (
          <div className="workflow-layout">
            <section className="panel workflow-prompt" aria-labelledby="workflow-prompt-title">
              <div className="workflow-section-title"><span className="workspace-title-icon"><Sparkles size={18} aria-hidden="true" /></span><h2 id="workflow-prompt-title">Yêu cầu thiết kế</h2></div>
              <FormField label="Mô tả nhu cầu"><textarea id="workflow-prompt" rows={5} maxLength={2000} disabled={busy} value={description} placeholder="Quy trình bắt đầu khi nào, ai tham gia và cần hoàn tất việc gì?" onChange={(event) => { setDescription(event.target.value); setGuided(false); }} /></FormField>
              <button className="secondary-button workflow-example" disabled={busy || dirty} onClick={useExample}>Dùng mẫu nghỉ việc và bàn giao</button>
              <details className="workflow-brief"><summary>Ví dụ khác</summary><div className="workflow-step-actions">{otherExamples.map((item) => <button key={item.label} className="secondary-button" disabled={busy || dirty} onClick={() => { setDescription(item.description); setBrief(emptyBrief); setGuided(false); }}>{item.label}</button>)}</div></details>
              <details className="workflow-brief">
                <summary>Thông tin áp dụng</summary>
                <div className="workflow-brief-fields">{briefFields.map(({ key, label, example }) => <FormField key={key} label={label} hint={!brief[key] && guided ? `Gợi ý cần rà soát · ${example}` : undefined}><input value={brief[key]} maxLength={130} placeholder={example} disabled={busy} onChange={(event) => setBrief({ ...brief, [key]: event.target.value })} /></FormField>)}</div>
              </details>
              <FormField label="Cách tạo bản nháp" hint={mode === "gemini" ? "Nội dung đã nhập sẽ được gửi đến Gemini. Chỉ dùng dữ liệu giả lập." : "Dùng quy tắc demo và mẫu có sẵn."}><select aria-label="Chế độ AI" disabled={busy} value={mode} onChange={(event) => setMode(event.target.value as Mode)}><option value="simulation">Mô phỏng</option><option value="gemini" disabled={!provider.configured}>Gemini{!provider.configured ? " · chưa cấu hình" : ""}</option></select></FormField>
              {prompt.length > 2000 && <p className="workflow-error" role="alert">Rút gọn mô tả hoặc thông tin áp dụng để còn tối đa 2.000 ký tự.</p>}
              {dirty && <small>Lưu bản đang chỉnh trước khi tạo bản mới.</small>}
              <button className="primary-button" disabled={busy || dirty || description.trim().length < 20 || prompt.length > 2000} onClick={() => void generate()}><Sparkles size={16} />{operation === "generate" ? "Đang tạo bản nháp…" : error && !draft ? "Thử tạo lại" : "Tạo bản nháp"}</button>
            </section>
            {draft ? (
              <section className="panel workflow-editor" aria-labelledby="workflow-editor-title">
                <div className="workflow-section-title"><span className="workspace-title-icon"><ListChecks size={18} aria-hidden="true" /></span><h2 id="workflow-editor-title">Bản thiết kế</h2><StatusPill tone={draft.status === "confirmed-demo" ? "success" : "neutral"}>{dirty ? "Chưa lưu" : draft.status === "confirmed-demo" ? "Đã xác nhận" : "Bản nháp"}</StatusPill></div>
                <div className="workflow-name"><FormField label="Tên quy trình"><input disabled={busy} maxLength={160} value={draft.workflow.name} onChange={(event) => change({ ...draft.workflow, name: event.target.value })} /></FormField><small>Phiên bản {draft.version} · {draft.mode === "gemini" ? "Gemini" : "Mô phỏng"}</small></div>
                <div className="workflow-step-layout">
                  <div className="workflow-step-column">
                    <nav className="workflow-step-list" aria-label="Các bước quy trình">{draft.workflow.steps.map((item, index) => <button key={item.id} aria-current={index === selected ? "step" : undefined} onClick={() => setSelected(index)}><b>{index + 1}</b><span><strong>{item.name}</strong><small>{item.role} · {kinds[item.kind]}</small></span></button>)}</nav>
                    <button className="secondary-button" disabled={busy || draft.workflow.steps.length >= 16} onClick={addStep}><Plus size={14} /> Thêm bước</button>
                  </div>
                  {step && <StepEditor step={step} targets={draft.workflow.steps.filter((item) => item.id !== step.id)} selected={selected} length={draft.workflow.steps.length} busy={busy} patch={patchStep} move={moveStep} remove={removeStep} />}
                </div>
                <details className="workflow-summary"><summary>Tóm tắt quy trình</summary><textarea aria-label="Tóm tắt quy trình" rows={3} maxLength={1500} disabled={busy} value={draft.workflow.summary} onChange={(event) => change({ ...draft.workflow, summary: event.target.value })} /></details>
                {!!errors.length && <ul className="workflow-error" aria-label="Lỗi cấu trúc">{errors.map((message) => <li key={message}>{message}</li>)}</ul>}
                <footer className="workflow-footer">
                  <button className="secondary-button" disabled={busy || !!errors.length} onClick={() => void save(false)}>{operation === "save" ? "Đang lưu…" : "Lưu bản nháp"}</button>
                  <button className="primary-button" disabled={busy} onClick={() => { setReviewed(false); setPreview(true); }}>Xem trước <ArrowRight size={15} /></button>
                </footer>
              </section>
            ) : <section className="panel workflow-empty" aria-busy={operation === "generate"}><span className="workspace-title-icon"><GitBranch size={26} /></span><h2>{operation === "generate" ? "Đang soạn các bước…" : "Bản thiết kế"}</h2><p>{operation === "generate" ? "Bạn có thể tiếp tục sau khi bản nháp được tạo." : "Nhập mô tả hoặc dùng mẫu để tạo bản nháp đầu tiên."}</p></section>}
          </div>
        )}
      </>}
      {draft && <WorkflowDialog open={preview} onOpenChange={setPreview} title="Rà soát thiết kế" description={draft.workflow.name} footer={<><button className="secondary-button" onClick={() => setPreview(false)}>Tiếp tục chỉnh</button><button className="primary-button" disabled={busy || access !== 200 || !!errors.length || !reviewed} onClick={() => void save(true)}>{operation === "confirm" ? "Đang xác nhận…" : "Xác nhận thiết kế demo"}</button></>}>
        <div className="workflow-review">
          {error && <p className="workflow-error" role="alert">{error}{conflict && <button className="secondary-button" onClick={() => void readLatest()}>Xem phiên bản mới</button>}</p>}
          <dl>{briefFields.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{draftBrief[key] || "Cần rà soát"}</dd></div>)}</dl>
          {missingDetails.length > 0 && <p>Kiểm tra các thông tin áp dụng chưa xác định trước khi sử dụng bản thiết kế.</p>}
          <ol>{draft.workflow.steps.map((item) => {
            const details = readStepDetail(item.detail);
            return <li key={item.id}><strong>{item.name}</strong><p>{item.role}{details.deadline && ` · ${details.deadline}`}</p>{details.documents && <p>{details.documents}</p>}<p>{item.kind === "condition" ? `${item.condition} · Đúng → ${title(item.yes)} · Sai → ${title(item.no)}` : item.kind === "end" ? "Kết thúc" : `Tiếp theo → ${title(item.next)}`}</p></li>;
          })}</ol>
          {!!unresolvedRoles.length && <p className="workflow-attention">Vai trò cần đối chiếu trước khi áp dụng · {unresolvedRoles.join(", ")}</p>}
          {!!errors.length && <p className="workflow-error">Cần sửa các lỗi cấu trúc để xác nhận.</p>}
          <p><strong>Tác động khi xác nhận</strong> · Chỉ ghi nhận bản thiết kế demo. Kích hoạt mẫu và khởi tạo hồ sơ cho nhân viên chưa được hỗ trợ trong trình này.</p>
          <label className="workflow-review-confirm"><input type="checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)} /> Tôi đã rà soát vai trò, mốc hạn và thứ tự.</label>
        </div>
      </WorkflowDialog>}
      {latest && <WorkflowDialog open onOpenChange={(open) => { if (!open) setLatest(null); }} title="Phiên bản mới trên máy chủ" description={`Phiên bản ${latest.version} · ${latest.workflow.name}`} footer={<><button className="secondary-button" onClick={() => setLatest(null)}>Giữ nội dung đang chỉnh</button><button className="primary-button" onClick={() => openDraft(latest)}>Mở phiên bản mới</button></>}><p>Mở phiên bản mới sẽ thay phần chỉnh sửa hiện tại. Bạn có thể giữ bản đang chỉnh để đối chiếu.</p></WorkflowDialog>}
    </section>
  );
}

function StepEditor({ step, targets, selected, length, busy, patch, move, remove }: {
  step: WorkflowStep; targets: WorkflowStep[]; selected: number; length: number; busy: boolean;
  patch: (patch: Partial<WorkflowStep>) => void; move: (offset: -1 | 1) => void; remove: () => void;
}) {
  const detail = readStepDetail(step.detail);
  const updateDetail = (key: keyof typeof detail, value: string) => patch({ detail: writeStepDetail({ ...detail, [key]: value }) });
  function targetField(key: "next" | "yes" | "no", label: string) {
    return <FormField key={key} label={label}><select value={step[key]} onChange={(event) => patch({ [key]: event.target.value })}><option value="">Chọn bước đích</option>{targets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></FormField>;
  }
  return <fieldset className="workflow-step-form" disabled={busy}>
    <legend>Bước {selected + 1}</legend>
    <FormField label="Tên bước"><input maxLength={160} value={step.name} onChange={(event) => patch({ name: event.target.value })} /></FormField>
    <div className="workflow-fields">
      <FormField label="Vai trò phụ trách"><input maxLength={100} value={step.role} onChange={(event) => patch({ role: event.target.value })} /></FormField>
      <FormField label="Loại bước"><select value={step.kind} onChange={(event) => patch({ kind: event.target.value as WorkflowStep["kind"], next: "", yes: "", no: "", condition: "" })}>{Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></FormField>
    </div>
    <FormField label="Hướng dẫn bước"><textarea rows={2} maxLength={700} value={detail.description} onChange={(event) => updateDetail("description", event.target.value)} /></FormField>
    <div className="workflow-fields">
      <FormField label="Hạn tương đối"><input maxLength={100} placeholder="Theo mốc của hồ sơ" value={detail.deadline} onChange={(event) => updateDetail("deadline", event.target.value)} /></FormField>
      <FormField label="Tài liệu cần đối chiếu"><input maxLength={100} value={detail.documents} onChange={(event) => updateDetail("documents", event.target.value)} /></FormField>
    </div>
    {step.kind === "condition" ? <div className="workflow-branches"><FormField label="Điều kiện"><textarea rows={2} maxLength={300} value={step.condition} onChange={(event) => patch({ condition: event.target.value })} /></FormField><div className="workflow-fields">{targetField("yes", "Nhánh đúng")}{targetField("no", "Nhánh sai")}</div></div> : step.kind !== "end" && targetField("next", "Bước tiếp theo")}
    <div className="workflow-step-actions">
      <button className="secondary-button" disabled={selected === 0} onClick={() => move(-1)}><ArrowUp size={14} /> Lên</button>
      <button className="secondary-button" disabled={selected === length - 1} onClick={() => move(1)}><ArrowDown size={14} /> Xuống</button>
      <button className="secondary-button" disabled={length <= 2} onClick={remove}><Trash2 size={14} /> Xóa bước</button>
    </div>
  </fieldset>;
}
