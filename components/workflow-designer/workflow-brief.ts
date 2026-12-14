import type { Workflow, WorkflowStep } from "@/lib/workflow-designer/model";

export const briefFields = [
  { key: "process", label: "Nghiệp vụ", example: "Nghỉ việc và bàn giao" },
  { key: "scope", label: "Phạm vi áp dụng", example: "Nhân viên thuộc đơn vị áp dụng chính sách" },
  { key: "trigger", label: "Sự kiện kích hoạt", example: "HR tiếp nhận hồ sơ nghỉ việc hoặc căn cứ hết hạn hợp đồng" },
  { key: "audience", label: "Đối tượng áp dụng", example: "Nhân viên có hồ sơ nghỉ việc hợp lệ" },
  { key: "owner", label: "Người điều phối", example: "HR phụ trách hồ sơ" },
  { key: "deadline", label: "Mốc bàn giao", example: "Trước ngày làm việc cuối, theo chính sách và lịch đã duyệt" },
] as const;

type BriefKey = typeof briefFields[number]["key"];
export type WorkflowBrief = Record<BriefKey, string>;
export const emptyBrief: WorkflowBrief = { process: "", scope: "", trigger: "", audience: "", owner: "", deadline: "" };
export const handoverBrief: WorkflowBrief = {
  process: "Nghỉ việc và bàn giao",
  scope: "Đơn vị áp dụng chính sách bàn giao",
  trigger: "HR tiếp nhận hồ sơ nghỉ việc hoặc căn cứ hết hạn hợp đồng",
  audience: "Nhân viên có hồ sơ nghỉ việc hợp lệ",
  owner: "HR phụ trách hồ sơ",
  deadline: "Theo ngày làm việc cuối và lịch đã duyệt",
};
export const handoverPrompt = "Soạn quy trình nghỉ việc và bàn giao. Nếu chính sách yêu cầu, quản lý trực tiếp xác nhận kế hoạch bàn giao. HR kiểm tra căn cứ hồ sơ. IT thu hồi tài sản và quản trị hệ thống đối chiếu thời điểm khóa tài khoản. Để người phụ trách rà soát vai trò, hạn và thứ tự trước khi xác nhận thiết kế.";
const contextMarker = "\n\nThông tin áp dụng\n";

export function buildWorkflowPrompt(description: string, brief: WorkflowBrief) {
  const context = briefFields.flatMap(({ key, label }) => brief[key].trim() ? [`${label} · ${brief[key].trim()}`] : []);
  return description.trim() + (context.length ? contextMarker + context.join("\n") : "");
}

export function readWorkflowPrompt(prompt: string) {
  const index = prompt.lastIndexOf(contextMarker);
  if (index < 0) return { description: prompt, brief: emptyBrief };
  const context = prompt.slice(index + contextMarker.length).split("\n");
  const brief = { ...emptyBrief };
  for (const { key, label } of briefFields) {
    const prefix = `${label} · `;
    brief[key] = context.find((line) => line.startsWith(prefix))?.slice(prefix.length) ?? "";
  }
  return { description: prompt.slice(0, index), brief };
}

const metadataPattern = /\n(?=(?:Hạn tương đối|Tài liệu) · )/;
export function readStepDetail(detail: string) {
  const [description, ...metadata] = detail.split(metadataPattern);
  const deadline = metadata.find((line) => line.startsWith("Hạn tương đối · "))?.slice("Hạn tương đối · ".length) ?? "";
  const documents = metadata.find((line) => line.startsWith("Tài liệu · "))?.slice("Tài liệu · ".length) ?? "";
  return { description, deadline, documents };
}

export function writeStepDetail({ description, deadline, documents }: ReturnType<typeof readStepDetail>) {
  return description + (deadline ? `\nHạn tương đối · ${deadline}` : "") + (documents ? `\nTài liệu · ${documents}` : "");
}

export function handoverWorkflow(brief: WorkflowBrief): Workflow {
  const step = (id: string, name: string, role: string, kind: WorkflowStep["kind"], detail: string, next = ""): WorkflowStep =>
    ({ id, name, role, kind, detail, next, condition: "", yes: "", no: "" });
  return {
    name: "Nghỉ việc và bàn giao",
    summary: "Đối chiếu hồ sơ, bàn giao công việc và tài sản, rồi xác nhận các điều kiện đóng hồ sơ. Các vai trò và mốc thời gian phải được rà soát theo chính sách và hồ sơ nguồn.",
    steps: [
      { ...step("policy", "Đối chiếu chính sách bàn giao", "HR", "condition", "Đọc chính sách có hiệu lực cho hồ sơ cụ thể."), condition: "Chính sách yêu cầu quản lý trực tiếp xác nhận kế hoạch bàn giao", yes: "handover", no: "documents" },
      step("handover", "Xác nhận kế hoạch bàn giao", "Quản lý trực tiếp", "approval", "Thống nhất đầu việc, người tiếp nhận và lịch bàn giao.\nTài liệu · Kế hoạch bàn giao công việc", "documents"),
      step("documents", "Xác nhận hồ sơ thôi việc", brief.owner.trim().slice(0, 100) || "HR", "task", "Đối chiếu hồ sơ nguồn và ngày làm việc cuối.\nTài liệu · Đơn nghỉ, quyết định hoặc hồ sơ hết hạn hợp đồng", "asset"),
      step("asset", "Thu hồi tài sản", "IT", "task", "Đối chiếu danh mục tài sản và ghi nhận từng hạng mục bàn giao.\nTài liệu · Biên bản bàn giao tài sản", "account"),
      step("account", "Phối hợp khóa tài khoản", "System Admin", "task", "Kiểm tra hồ sơ và chỉ thực hiện theo thời điểm đã được phê duyệt.\nHạn tương đối · Theo thời điểm khóa trên hồ sơ", "complete"),
      step("complete", "Hoàn tất rà soát hồ sơ", "HR", "end", "Kiểm tra xác nhận và các mục còn vướng trước khi đóng hồ sơ."),
    ],
  };
}
