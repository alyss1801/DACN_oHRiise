import { z } from "zod";

export const workflowStepSchema = z.object({
  id: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/),
  name: z.string().trim().min(2).max(160),
  role: z.string().trim().min(2).max(100),
  kind: z.enum(["task", "approval", "condition", "end"]),
  detail: z.string().trim().max(800),
  next: z.string().max(40),
  condition: z.string().trim().max(300),
  yes: z.string().max(40),
  no: z.string().max(40),
}).strict();
export const workflowSchema = z.object({ name: z.string().trim().min(3).max(160), summary: z.string().trim().min(5).max(1500), steps: z.array(workflowStepSchema).min(2).max(16) }).strict();
export type Workflow = z.infer<typeof workflowSchema>;
export type WorkflowStep = Workflow["steps"][number];
export type WorkflowDraft = { id: string; ownerId: string; prompt: string; workflow: Workflow; mode: "simulation" | "gemini"; model?: string; status: "draft" | "confirmed-demo"; version: number; createdAt: string; updatedAt: string };

export function workflowErrors(input: unknown): string[] {
  const parsed = workflowSchema.safeParse(input);
  if (!parsed.success) return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  const { steps } = parsed.data;
  const errors: string[] = [];
  const ids = new Set(steps.map((step) => step.id));
  if (ids.size !== steps.length) errors.push("Mã bước phải duy nhất.");
  const edges = new Map<string, string[]>();
  for (const step of steps) {
    const targets = step.kind === "end" ? [] : step.kind === "condition" ? [step.yes, step.no] : [step.next];
    if (step.kind === "end" && (step.next || step.yes || step.no)) errors.push(`${step.name}: bước kết thúc không có đường đi tiếp.`);
    if (step.kind !== "condition" && (step.condition || step.yes || step.no)) errors.push(`${step.name}: chỉ bước điều kiện có nhánh Đúng/Sai.`);
    if (step.kind === "condition" && (!step.condition || step.next || step.yes === step.no)) errors.push(`${step.name}: cần điều kiện và hai đích khác nhau.`);
    if (targets.some((target) => !target || !ids.has(target))) errors.push(`${step.name}: hãy chọn đích hợp lệ cho mọi đường đi.`);
    if (targets.some((target) => ids.has(target) && steps.findIndex((item) => item.id === target) <= steps.findIndex((item) => item.id === step.id))) errors.push(`${step.name}: đường đi phải theo thứ tự các bước từ trên xuống.`);
    edges.set(step.id, targets.filter((target) => ids.has(target)));
  }
  if (!steps.some((step) => step.kind === "end")) errors.push("Cần ít nhất một bước kết thúc.");
  const visiting = new Set<string>(), visited = new Set<string>();
  function walk(id: string) {
    if (visiting.has(id)) { errors.push("Demo không hỗ trợ vòng lặp trong quy trình."); return; }
    if (visited.has(id)) return;
    visiting.add(id); visited.add(id);
    for (const target of edges.get(id) ?? []) walk(target);
    visiting.delete(id);
  }
  walk(steps[0].id);
  if (visited.size !== steps.length) errors.push("Có bước không thể đi tới từ bước đầu tiên.");
  return [...new Set(errors)];
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
export function simulateWorkflow(prompt: string): Workflow {
  const normalized = plain(prompt);
  const training = /dao tao|khoa hoc|hoc phi/.test(normalized), travel = /cong tac|chuyen di|di lai/.test(normalized);
  const topic = training ? "đào tạo" : travel ? "công tác" : /mua sam|trang thiet bi/.test(normalized) ? "mua sắm" : prompt.trim().split(/[.!?\n]/)[0].slice(0, 60);
  const steps: WorkflowStep[] = [];
  function add(name: string, role: string, detail: string, kind: WorkflowStep["kind"] = "task") {
    const step: WorkflowStep = { id: `step${steps.length + 1}`, name, role, detail, kind, next: "", condition: "", yes: "", no: "" };
    if (steps.length) steps[steps.length - 1].next = step.id;
    steps.push(step); return step;
  }
  add(`Gửi yêu cầu ${topic}`, "Nhân viên", training ? "Nêu khóa học, mục tiêu, lịch học và chi phí dự kiến." : travel ? "Nêu mục đích, địa điểm, lịch trình và chi phí dự kiến." : `Nhập thông tin và căn cứ theo mô tả: ${prompt.slice(0, 400)}`);
  add(`Xem xét đề xuất ${topic}`, /truong phong/.test(normalized) ? "Trưởng phòng" : "Quản lý trực tiếp", "Kiểm tra nhu cầu và kế hoạch công việc. Người phụ trách ghi quyết định; demo không thực hiện phê duyệt thật.", "approval");
  if (/\bhr\b|nhan su|dao tao/.test(normalized)) add(training ? "Rà soát kế hoạch đào tạo" : "Kiểm tra hồ sơ và chính sách", "HR", "Kiểm tra thông tin, chính sách và hồ sơ cần bổ sung.");
  const hasCondition = /neu\b|khi\b.*(vuot|tren|lon hon)|vuot ngan sach|vuot muc/.test(normalized);
  let gate: WorkflowStep | undefined;
  if (hasCondition) {
    const explicit = prompt.match(/(?:nếu|khi)\s+(.+?)(?:\s+thì\s+|[,;.]|$)/i)?.[1];
    gate = add("Kiểm tra điều kiện", "Người xử lý hồ sơ", "Hai nhánh là chỉ dẫn cần người dùng xem lại, không tự đánh giá trên dữ liệu thật.", "condition");
    gate.condition = explicit?.trim().slice(0, 300) || "Chi phí vượt ngân sách được duyệt";
    const role = /ke toan|tai chinh|ngan sach|chi phi/.test(normalized) ? "Kế toán" : /giam doc/.test(normalized) ? "Giám đốc" : "Người phê duyệt bổ sung";
    const extra = add("Phê duyệt bổ sung theo điều kiện", role, `Chỉ đi qua bước này nếu: ${gate.condition}.`, "approval");
    gate.next = ""; gate.yes = extra.id;
  } else if (/ke toan|tai chinh/.test(normalized)) add("Kiểm tra chi phí", "Kế toán", "Kiểm tra dự toán theo yêu cầu mô tả.", "approval");
  if (/giam doc/.test(normalized) && !steps.some((step) => step.role === "Giám đốc")) add("Xác nhận của Giám đốc", "Giám đốc", "Xem lại đề xuất theo phạm vi thẩm quyền.", "approval");
  const finish = add(`Hoàn tất thiết kế ${topic}`, "HR", "Kết thúc bản thiết kế demo. Không tạo đơn, chi trả hay kích hoạt tác vụ nhân sự.", "end");
  if (gate) gate.no = steps.find((step) => step.role === "Giám đốc" && step.id !== gate?.yes)?.id ?? finish.id;
  const workflow = { name: `Quy trình yêu cầu ${topic}`, summary: prompt.trim().slice(0, 1500), steps };
  const errors = workflowErrors(workflow);
  if (errors.length) throw new Error(errors.join(" "));
  return workflow;
}
