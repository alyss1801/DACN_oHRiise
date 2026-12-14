"use client";

import { useId, useState } from "react";
import { backendApi } from "@/components/authenticated-application";
import { useBackendSnapshot } from "@/components/use-backend-snapshot";
import type { PersonalProfile, ProfileRecord } from "@/lib/backend-demo/types";
import {
  Award,
  BadgeCheck,
  Building2,
  Camera,
  Edit3,
  Eye,
  EyeOff,
  GraduationCap,
  IdCard,
  Landmark,
  Laptop2,
  Mail,
  MapPin,
  Phone,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useSession } from "@/features/session/session-context";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import type { HrAsset, HrAssetHandover } from "@/features/hr/hr-demo-data";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { demoBusinessNow } from "@/lib/demo-clock";
import {
  FormField,
  StatusPill,
  WorkflowDialog,
  WorkspaceHeader,
} from "./workspace-frame";

const sections = [
  "Thông tin cá nhân",
  "Công việc",
  "Liên hệ",
  "Ngân hàng",
  "Chứng chỉ & bằng cấp",
  "Thiết bị",
];

type RecordKind = "education" | "certificate";
const emptyProfile: PersonalProfile = { contact: { phone: "", address: "" }, education: [], certificates: [] };

async function avatarData(file: File) {
  if (!["image/jpeg", "image/png"].includes(file.type) || file.size > 5_000_000) throw new Error("Chọn ảnh PNG hoặc JPEG dưới 5 MB.");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Không thể xử lý ảnh.");
    const size = Math.min(image.width, image.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 96, 96);
    context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 96, 96);
    return canvas.toDataURL("image/jpeg", 0.75);
  } finally { image.close(); }
}


const initialEducation: ProfileRecord[] = [
  { id: "edu-1", title: "Đại học Khoa học Tự nhiên TP.HCM", organization: "Cử nhân Công nghệ Thông tin", detail: "Chuyên ngành Đồ họa số", period: "2015 – 2019" },
  { id: "edu-2", title: "Đại học Kiến trúc TP.HCM", organization: "Chứng nhận Thiết kế trải nghiệm", detail: "UX Research & Interaction Design", period: "2020 – 2021" },
];

const initialCertificates: ProfileRecord[] = [
  { id: "cert-1", title: "Google UX Design Professional", organization: "Google Career Certificates", detail: "Credential ID · GUX-2025-248", period: "08/2025 · Không thời hạn" },
  { id: "cert-2", title: "Professional Scrum Master I", organization: "Scrum.org", detail: "Credential ID · PSM-982184", period: "03/2024 · Không thời hạn" },
];

export function ProfileWorkspace() {
  const { session, fieldVisibility } = useSession();
  const { employees, assets, assetHandovers, applyAssetAction } = useHrDemo();
  const selfId = (session.employeeId ?? personaEmployeeIds[session.id]);
  const me = employees.find((item) => item.id === selfId);
  const devices = assets.filter((item) => item.holderId === selfId);
  const [section, setSection] = useState(sections[0]);
  const [detailsVisible, setDetailsVisible] = useState(true);
  const backend = useBackendSnapshot("profile", emptyProfile);
  const [localContact, setContact] = useState({ phone: "090 315 8826", address: "72 Nguyễn Thị Minh Khai, Quận 3, TP.HCM" });
  const contact = backend.connected ? backend.snapshot.contact : localContact;
  const [contactDraft, setContactDraft] = useState<typeof contact | null>(null);
  const contactFormId = useId();
  const [photoName, setPhotoName] = useState("");
  const [localEducation, setEducation] = useState(initialEducation);
  const [localCertificates, setCertificates] = useState(initialCertificates);
  const education = backend.connected ? backend.snapshot.education : localEducation;
  const certificates = backend.connected ? backend.snapshot.certificates : localCertificates;
  const [recordEditor, setRecordEditor] = useState<{ kind: RecordKind; item?: ProfileRecord } | null>(null);
  const [recordDraft, setRecordDraft] = useState<Omit<ProfileRecord, "id">>({ title: "", organization: "", detail: "", period: "" });

  const mask = (field: string, value: string) => {
    if (!detailsVisible) return "••••••••";
    const visibility = fieldVisibility(field);
    if (visibility === "hidden") return "Không được phép xem";
    if (visibility === "masked")
      return value.replace(/[0-9A-Za-zÀ-ỹ](?=.{4})/g, "•");
    return value;
  };

  const privateValue = (value: string) => detailsVisible ? value : "••••••••";

  async function saveProfile(command: object) {
    try { backend.replace(await backendApi<PersonalProfile>("profile", command)); return true; }
    catch (cause) { toast.error((cause as Error).message); return false; }
  }

  async function saveContact(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = contactDraft?.phone.trim();
    const address = contactDraft?.address.trim();
    if (!phone || !address) {
      toast.error("Vui lòng nhập số điện thoại và địa chỉ.");
      return;
    }
    if (backend.connected) { if (!await saveProfile({ action: "contact", phone, address })) return; }
    else setContact({ phone, address });
    setContactDraft(null);
    toast.success("Đã cập nhật thông tin liên hệ.");
  }

  function openRecordEditor(kind: RecordKind, item?: ProfileRecord) {
    setRecordEditor({ kind, item });
    setRecordDraft(item ? { title: item.title, organization: item.organization, detail: item.detail, period: item.period } : { title: "", organization: "", detail: "", period: "" });
  }

  async function saveRecord() {
    if (!recordEditor || !recordDraft.title.trim() || !recordDraft.organization.trim()) {
      toast.error("Vui lòng nhập tên và đơn vị cấp.");
      return;
    }
    const update = (items: ProfileRecord[]) => recordEditor.item
      ? items.map((item) => item.id === recordEditor.item?.id ? { ...item, ...recordDraft } : item)
      : [...items, { id: `${recordEditor.kind}-${Date.now()}`, ...recordDraft }];
    if (backend.connected) {
      const kind = recordEditor.kind === "education" ? "education" : "certificates";
      if (!await saveProfile({ action: "save-record", kind, id: recordEditor.item?.id, ...recordDraft })) return;
    } else if (recordEditor.kind === "education") setEducation(update);
    else setCertificates(update);
    toast.success(recordEditor.item ? "Đã cập nhật thông tin." : "Đã thêm thông tin mới.");
    setRecordEditor(null);
  }

  async function removeRecord(kind: RecordKind, id: string) {
    if (backend.connected) {
      if (!await saveProfile({ action: "remove-record", kind: kind === "education" ? kind : "certificates", id })) return;
    } else if (kind === "education") setEducation((items) => items.filter((item) => item.id !== id));
    else setCertificates((items) => items.filter((item) => item.id !== id));
    toast.success("Đã xóa mục khỏi hồ sơ.");
  }

  function acknowledgeDevice(asset: HrAsset) {
    if (!selfId) return;
    const result = applyAssetAction({ type: "acknowledge", assetId: asset.id, employeeId: selfId, at: demoBusinessNow().toISOString(), expectedVersion: asset.version ?? 1 });
    if (!result.ok) { toast.error(result.error); return; }
    toast.success("Đã xác nhận nhận thiết bị trong dữ liệu demo cục bộ.");
  }

  return (
    <div className="page-stack">
      <WorkspaceHeader
        eyebrow="HỒ SƠ CÁ NHÂN"
        title="Hồ sơ của tôi"
        description="Quản lý thông tin cá nhân, công việc và các tài liệu liên quan."
        action={
          <div className="header-actions profile-header-actions">
            <button className="secondary-button" onClick={() => setDetailsVisible((value) => !value)} aria-pressed={detailsVisible}>
              {detailsVisible ? <EyeOff size={16} strokeWidth={1.5} /> : <Eye size={16} strokeWidth={1.5} />}
              {detailsVisible ? "Ẩn thông tin" : "Hiện thông tin"}
            </button>
            <button className="primary-button" onClick={() => setContactDraft(contact)}>
              <Edit3 size={16} strokeWidth={1.5} /> Cập nhật hồ sơ
            </button>
          </div>
        }
      />
      <section className="profile-layout">
        <aside className="panel profile-summary">
          <div className="profile-photo">
            {backend.snapshot.avatar
              // eslint-disable-next-line @next/next/no-img-element -- The inline image is already resized on upload.
              ? <img src={backend.snapshot.avatar} width={96} height={96} alt="" style={{ borderRadius: "inherit", width: "100%", height: "100%", objectFit: "cover" }} />
              : <span>{me?.initials ?? "HR"}</span>}
            <label
              aria-label="Đổi ảnh đại diện"
              title={photoName || "Đổi ảnh đại diện"}
            >
              <Camera size={14} strokeWidth={1.5} />
              <input
                className="sr-only"
                type="file"
                accept="image/png,image/jpeg"
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    if (backend.connected) {
                      try { if (!await saveProfile({ action: "avatar", data: await avatarData(file) })) return; }
                      catch (cause) { toast.error((cause as Error).message); return; }
                    }
                    setPhotoName(file.name);
                    toast.success(`Đã chọn ${file.name} làm ảnh đại diện.`);
                  }
                }}
              />
            </label>
          </div>
          <h3>{me?.name ?? session.label}</h3>
          <p>{me?.position ?? session.role}</p>
          <StatusPill tone="success">
            <BadgeCheck size={13} strokeWidth={1.5} /> Đang làm việc
          </StatusPill>
          <div className="profile-meta">
            <div>
              <IdCard size={15} strokeWidth={1.5} />
              <span>Mã nhân viên</span>
              <strong>{selfId}</strong>
            </div>
            <div>
              <Building2 size={15} strokeWidth={1.5} />
              <span>Phòng ban</span>
              <strong>{me?.department}</strong>
            </div>
            <div>
              <MapPin size={15} strokeWidth={1.5} />
              <span>Chi nhánh</span>
              <strong>{session.branch}</strong>
            </div>
          </div>
          <div className="profile-completion">
            <div>
              <span>Độ hoàn thiện hồ sơ</span>
              <strong>92%</strong>
            </div>
            <i>
              <b />
            </i>
            <small>Bổ sung chứng chỉ chuyên môn để hoàn tất.</small>
          </div>
        </aside>
        <div className="panel profile-detail">
          <div className="segment-control profile-tabs" role="tablist">
            {sections.map((item) => (
              <button
                key={item}
                role="tab"
                aria-selected={section === item}
                className={section === item ? "is-active" : ""}
                onClick={() => setSection(item)}
              >
                {item}
              </button>
            ))}
          </div>
          {section === "Thông tin cá nhân" && (
            <div className="info-section">
              <SectionTitle
                icon={UserRound}
                title="Thông tin cơ bản"
                subtitle="Thông tin định danh trong hồ sơ nhân sự."
              />
              <div className="info-grid">
                <Info label="Họ và tên" value={me?.name ?? ""} />
                <Info label="Ngày sinh" value={privateValue("18/04/1997")} sensitive={!detailsVisible} />
                <Info label="Giới tính" value="Nữ" />
                <Info
                  label="CCCD"
                  value={mask("citizenId", "079197008826")}
                  sensitive={fieldVisibility("citizenId") !== "visible"}
                />
                <Info label="Quốc tịch" value="Việt Nam" />
                <Info label="Tình trạng hôn nhân" value="Độc thân" />
              </div>
            </div>
          )}
          {section === "Công việc" && (
            <div className="info-section">
              <SectionTitle
                icon={Building2}
                title="Thông tin công việc"
                subtitle="Cơ cấu và quan hệ báo cáo hiện tại."
              />
              <div className="info-grid">
                <Info label="Chức danh" value={me?.position ?? ""} />
                <Info label="Phòng ban" value="Sản phẩm" />
                <Info label="Quản lý trực tiếp" value="Trần Minh Quân" />
                <Info label="Ngày vào làm" value="04/03/2024" />
                <Info label="Loại hình" value="Toàn thời gian" />
                <Info label="Nơi làm việc" value={me?.branch ?? ""} />
              </div>
            </div>
          )}
          {section === "Liên hệ" && (
            <div className="info-section">
              <SectionTitle
                icon={Phone}
                title="Thông tin liên hệ"
                subtitle="Bạn có thể tự cập nhật các trường này."
              />
              <div className="info-grid">
                <Info label="Email công ty" value={me?.email ?? ""} />
                <Info
                  label="Số điện thoại"
                  value={mask("phone", contact.phone)}
                  sensitive={fieldVisibility("phone") !== "visible"}
                />
                <Info
                  label="Địa chỉ"
                  value={mask("address", contact.address)}
                  sensitive={fieldVisibility("address") !== "visible"}
                  wide
                />
                <Info
                  label="Liên hệ khẩn cấp"
                  value={privateValue("Nguyễn Minh Anh · 091 882 4410")}
                  sensitive={!detailsVisible}
                  wide
                />
              </div>
            </div>
          )}
          {section === "Ngân hàng" && (
            <div className="info-section">
              <SectionTitle
                icon={Landmark}
                title="Thông tin nhận lương"
                subtitle="Dữ liệu được bảo vệ theo chính sách trường nhạy cảm."
              />
              <div className="info-grid">
                <Info label="Ngân hàng" value="Techcombank" />
                <Info
                  label="Số tài khoản"
                  value={mask("bankAccount", "19038372652018")}
                  sensitive
                />
                <Info label="Chủ tài khoản" value={privateValue("NGUYEN THU HA")} sensitive={!detailsVisible} />
                <Info label="Chi nhánh" value="TP. Hồ Chí Minh" />
              </div>
              <div className="privacy-note">
                <ShieldCheck size={16} strokeWidth={1.5} />
                <span>
                  Quyền hiện tại:{" "}
                  <strong>{fieldVisibility("bankAccount")}</strong>. Lượt xem
                  trường nhạy cảm được ghi vào audit log.
                </span>
              </div>
            </div>
          )}
          {section === "Chứng chỉ & bằng cấp" && (
            <div className="profile-records-section">
              <SectionTitle icon={Award} title="Chứng chỉ & bằng cấp" subtitle="Lịch sử học tập và chứng nhận chuyên môn trong một nơi." />
              <div className="profile-record-grid">
                <RecordTimeline icon={GraduationCap} title="Bằng cấp" items={education} onAdd={() => openRecordEditor("education")} onEdit={(item) => openRecordEditor("education", item)} onRemove={(id) => removeRecord("education", id)} />
                <RecordTimeline icon={Award} title="Chứng chỉ chuyên môn" items={certificates} onAdd={() => openRecordEditor("certificate")} onEdit={(item) => openRecordEditor("certificate", item)} onRemove={(id) => removeRecord("certificate", id)} />
              </div>
            </div>
          )}
          {section === "Thiết bị" && (
            <div className="profile-devices-section">
              <div className="profile-section-head">
                <SectionTitle icon={Laptop2} title="Thiết bị của tôi" subtitle="Cùng nguồn bàn giao với HR; người nhận xác nhận trước khi tính là đã cấp." />
              </div>
              <div className="profile-device-list">
                {devices.map((device) => <DeviceRow key={device.id} device={device} handover={assetHandovers.find((item) => item.assetId === device.id && !item.returnedAt)} onAcknowledge={() => acknowledgeDevice(device)} />)}
                {!devices.length && <p className="hr-empty">Chưa có thiết bị được bàn giao cho hồ sơ này.</p>}
              </div>
            </div>
          )}
        </div>
      </section>
      <WorkflowDialog
        open={contactDraft !== null}
        onOpenChange={(open) => { if (!open) setContactDraft(null); }}
        title="Cập nhật thông tin liên hệ"
        description="Chỉnh sửa số điện thoại và địa chỉ hiển thị trong hồ sơ demo."
        footer={
          <>
            <button
              className="secondary-button"
              onClick={() => setContactDraft(null)}
            >
              Hủy
            </button>
            <button className="primary-button" type="submit" form={contactFormId}>
              Lưu thay đổi
            </button>
          </>
        }
      >
        {contactDraft && <form id={contactFormId} className="form-grid" onSubmit={saveContact}>
          <FormField label="Email công ty">
            <div className="input-wrap">
              <Mail size={15} strokeWidth={1.5} />
              <input value={me?.email ?? ""} disabled />
            </div>
          </FormField>
          <FormField label="Số điện thoại" required>
            <div className="input-wrap">
              <Phone size={15} strokeWidth={1.5} />
              <input
                type="tel"
                required
                value={contactDraft.phone}
                onChange={(event) => setContactDraft({ ...contactDraft, phone: event.target.value })}
              />
            </div>
          </FormField>
          <FormField label="Địa chỉ hiện tại" required>
            <textarea
              required
              value={contactDraft.address}
              onChange={(event) => setContactDraft({ ...contactDraft, address: event.target.value })}
            />
          </FormField>
        </form>}
      </WorkflowDialog>
      <WorkflowDialog
        open={recordEditor !== null}
        onOpenChange={(open) => !open && setRecordEditor(null)}
        title={`${recordEditor?.item ? "Chỉnh sửa" : "Thêm"} ${recordEditor?.kind === "education" ? "bằng cấp" : "chứng chỉ"}`}
        description="Thông tin được hiển thị theo thứ tự thời gian trong hồ sơ của bạn."
        footer={<><button className="secondary-button" onClick={() => setRecordEditor(null)}>Hủy</button><button className="primary-button" onClick={saveRecord}>Lưu thông tin</button></>}
      >
        <div className="form-grid two-cols">
          <FormField label={recordEditor?.kind === "education" ? "Trường / cơ sở đào tạo" : "Tên chứng chỉ"} required><input value={recordDraft.title} onChange={(event) => setRecordDraft((draft) => ({ ...draft, title: event.target.value }))} /></FormField>
          <FormField label={recordEditor?.kind === "education" ? "Bằng cấp / chương trình" : "Đơn vị cấp"} required><input value={recordDraft.organization} onChange={(event) => setRecordDraft((draft) => ({ ...draft, organization: event.target.value }))} /></FormField>
          <FormField label="Thời gian"><input value={recordDraft.period} onChange={(event) => setRecordDraft((draft) => ({ ...draft, period: event.target.value }))} placeholder="Ví dụ: 2020 – 2024" /></FormField>
          <FormField label="Chi tiết"><input value={recordDraft.detail} onChange={(event) => setRecordDraft((draft) => ({ ...draft, detail: event.target.value }))} placeholder="Chuyên ngành hoặc mã chứng nhận" /></FormField>
        </div>
      </WorkflowDialog>
    </div>
  );
}

function RecordTimeline({ icon: Icon, title, items, onAdd, onEdit, onRemove }: { icon: LucideIcon; title: string; items: ProfileRecord[]; onAdd: () => void; onEdit: (item: ProfileRecord) => void; onRemove: (id: string) => void }) {
  return <article className="profile-record-card">
    <header><div><span><Icon size={17} strokeWidth={1.5} /></span><h4>{title}</h4></div><button className="record-add-button" onClick={onAdd}><Plus size={14} strokeWidth={1.7} /> Thêm</button></header>
    <div className="profile-timeline">
      {items.map((item) => <div className="profile-timeline-item" key={item.id}><i /><div><strong>{item.title}</strong><span>{item.organization}</span><small>{item.detail}</small><time>{item.period}</time></div><div className="record-row-actions"><button onClick={() => onEdit(item)} aria-label={`Sửa ${item.title}`} title="Chỉnh sửa"><Edit3 size={14} strokeWidth={1.5} /></button><button onClick={() => onRemove(item.id)} aria-label={`Xóa ${item.title}`} title="Xóa"><Trash2 size={14} strokeWidth={1.5} /></button></div></div>)}
    </div>
  </article>;
}

function DeviceRow({ device, handover, onAcknowledge }: { device: HrAsset; handover?: HrAssetHandover; onAcknowledge: () => void }) {
  const label = device.status === "awaiting_receipt" ? "Chờ bạn xác nhận" : device.status === "awaiting_return" ? "Chờ thu hồi" : "Đang sử dụng";
  return <article className="profile-device-row"><span className="device-icon"><Laptop2 size={20} strokeWidth={1.5} /></span><div className="device-copy"><strong>{device.name}</strong><span>{device.category} · <b>{device.id}</b></span><small>{handover?.source === "seed" ? "Bản ghi mẫu; chưa có biên bản gốc" : handover ? `${handover.conditionOut} · ${handover.accessories}` : "Chưa có biên bản"}</small></div><div className="device-meta"><span>Serial</span><strong>{device.serial}</strong><small>{device.assignedAt ?? "—"}</small></div><StatusPill tone={device.status === "assigned" ? "success" : "warning"}>{label}</StatusPill>{device.status === "awaiting_receipt" && <button className="secondary-button" onClick={onAcknowledge}>Xác nhận đã nhận</button>}</article>;
}

function SectionTitle({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: typeof UserRound;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="section-title">
      <span>
        <Icon size={17} strokeWidth={1.5} />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}
function Info({
  label,
  value,
  sensitive,
  wide,
}: {
  label: string;
  value: string;
  sensitive?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={wide ? "info-item wide" : "info-item"}>
      <span>
        {label}
        {sensitive && <EyeOff size={12} strokeWidth={1.5} />}
      </span>
      <strong>{value}</strong>
    </div>
  );
}
