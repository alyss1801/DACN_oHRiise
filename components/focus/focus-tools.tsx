"use client";

import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Clock3, RotateCcw, X } from "lucide-react";
import { useDemoClock } from "@/features/demo/demo-clock-context";
import { useDemoData } from "@/features/demo/demo-data-context";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { useLeaveDemo } from "@/features/leave/leave-demo-context";
import { useWfhDemo } from "@/features/wfh/wfh-demo-context";
import { useCommunications } from "@/features/communications/communications-context";
import { useIam } from "@/features/admin/iam/iam-context";
import { useSession } from "@/features/session/session-context";
import styles from "./focus.module.css";

export function FocusTools({ open, onOpenChange, onReset }: { open: boolean; onOpenChange: (open: boolean) => void; onReset: () => void }) {
  const clock = useDemoClock();
  const { session, backendUser } = useSession();
  const { resetHrDemo } = useHrDemo();
  const { resetLeaveDemo } = useLeaveDemo();
  const { resetWfhDemo } = useWfhDemo();
  const { resetBusinessRequests } = useDemoData();
  const { resetCommunicationsDemo } = useCommunications();
  const { resetIamDemo } = useIam();
  const [confirmReset, setConfirmReset] = useState(false);

  function changeOpen(next: boolean) { setConfirmReset(false); onOpenChange(next); }
  return <Dialog.Root open={open} onOpenChange={changeOpen}><Dialog.Portal>
    <Dialog.Overlay className={styles.overlay} />
    <Dialog.Content className={`${styles.modal} ${styles.tools}`}>
      <div className={styles.modalHeading}><div><Dialog.Title>Công cụ demo</Dialog.Title><Dialog.Description>Ngày nghiệp vụ hiện tại: {clock.businessDate.split("-").reverse().join("/")}</Dialog.Description></div><Dialog.Close className={styles.smallButton} aria-label="Đóng công cụ"><X size={18} /></Dialog.Close></div>
      <section className={styles.toolSection}><h3><Clock3 size={17} />Đồng hồ nghiệp vụ</h3>
        <label>Chế độ<select value={clock.mode} disabled={Boolean(backendUser)} onChange={(event) => clock.setMode(event.target.value as "scenario" | "real")}><option value="scenario">Ngày kịch bản</option><option value="real">Thời gian thực</option></select></label>
        {clock.mode === "scenario" && <label>Ngày kịch bản<input type="date" value={clock.scenarioDate} onChange={(event) => clock.setScenarioDate(event.target.value)} /></label>}
      </section>
      {session.id === "system-admin" && <section className={styles.toolSection}><h3><RotateCcw size={17} />Dữ liệu mẫu</h3><p>Dùng chung dữ liệu với demo hiện tại. Đặt lại sẽ khôi phục HR, phép, WFH, IAM, email và thông báo của cả hai giao diện.</p>
        {!confirmReset ? <button className="secondary-button" onClick={() => setConfirmReset(true)}>Đặt lại dữ liệu demo</button> : <div className={styles.resetConfirmation}><strong>Xác nhận khôi phục dữ liệu mẫu?</strong><div className={styles.modalActions}><button className="secondary-button" onClick={() => setConfirmReset(false)}>Hủy</button><button className="primary-button" onClick={() => { resetHrDemo(); resetLeaveDemo(); resetBusinessRequests(); resetWfhDemo(); resetIamDemo(); resetCommunicationsDemo(); onReset(); changeOpen(false); }}>Xác nhận đặt lại</button></div></div>}
      </section>}
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
