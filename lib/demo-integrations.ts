// Browser-only demo registry. These are product capabilities, not live health checks.
export const demoIntegrations = [
  { id: "misa", name: "MISA AMIS", state: "Chưa kết nối", detail: "Dữ liệu công hiện có thể tải xuống dưới dạng CSV nội bộ." },
  { id: "workflow-ai", name: "AI thiết kế quy trình", state: "Theo cấu hình hệ thống", detail: "Dùng Gemini khi đã cấu hình. Có thể chọn chế độ mô phỏng trong màn thiết kế." },
  { id: "devices", name: "Thiết bị chấm công", state: "Mô phỏng", detail: "Hiển thị bản ghi chấm công mẫu." },
] as const;
