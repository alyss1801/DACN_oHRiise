"use client";

import { useEffect, useRef, useState } from "react";
import { ThemeProvider } from "next-themes";
import * as Dialog from "@radix-ui/react-dialog";
import { Menu, X } from "lucide-react";
import { Toaster, toast } from "sonner";
import { AuthenticatedApplication } from "@/components/authenticated-application";
import { CommandMenu } from "@/components/command-menu";
import { ModuleWorkspace } from "@/components/module-workspace";
import { EmployeeHome } from "@/features/dashboard/employee-home";
import { DemoClockProvider, useDemoClock } from "@/features/demo/demo-clock-context";
import { DemoDataProvider } from "@/features/demo/demo-data-context";
import { WfhDemoProvider } from "@/features/wfh/wfh-demo-context";
import { SessionProvider, useSession } from "@/features/session/session-context";
import { HrDemoProvider } from "@/features/hr/hr-demo-context";
import { CommunicationsProvider } from "@/features/communications/communications-context";
import { LeaveDemoProvider } from "@/features/leave/leave-demo-context";
import { IamProvider, useIam } from "@/features/admin/iam/iam-context";
import { IamSessionBridge } from "@/features/session/iam-session-bridge";
import { ModuleVisualProvider, WorkspacePageTitle } from "@/features/employee/workspace-frame";
import { navigationFor } from "@/lib/navigation";
import type { PersonaId } from "@/lib/authorization/types";
import { FocusSidebar } from "./focus-sidebar";
import { FocusTools } from "./focus-tools";
import { focusHref, isFocusItemActive, normalizeFocusModule, staysInFocusDraft } from "./navigation";
import styles from "./focus.module.css";

// Only the provider composition is repeated here, deliberately leaving the
// classic entrypoint untouched. Models, storage keys, IAM and workflows are shared.
export function FocusProduct({ initialModule = "home" }: { initialModule?: string }) {
  return <AuthenticatedApplication>{(user, logout) => <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
    <DemoClockProvider><DemoDataProvider><WfhDemoProvider><SessionProvider>
      <HrDemoProvider><CommunicationsProvider><LeaveDemoProvider><IamProvider>
        <IamSessionBridge />
        <FocusWorkspace key={user.id} initialModule={initialModule} onSignOut={logout} />
        <Toaster position="bottom-right" richColors closeButton />
      </IamProvider></LeaveDemoProvider></CommunicationsProvider></HrDemoProvider>
    </SessionProvider></WfhDemoProvider></DemoDataProvider></DemoClockProvider>
  </ThemeProvider>}</AuthenticatedApplication>;
}

type PendingAction = { kind: "navigate"; id: string } | { kind: "persona"; id: PersonaId } | { kind: "signout" };

function FocusWorkspace({ initialModule, onSignOut }: { initialModule: string; onSignOut: () => void }) {
  const { session, setPersona } = useSession();
  const clock = useDemoClock();
  const iam = useIam();
  const draftTemplateId = iam.templateDraft ? iam.templateDraft.id ?? "new" : undefined;
  const [activeId, setActiveId] = useState(normalizeFocusModule(initialModule));
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const main = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const groups = navigationFor(session);
  const activeGroup = groups.find((group) => group.items.some((item) => isFocusItemActive(item.id, activeId)));
  const activeItem = activeGroup?.items.find((item) => isFocusItemActive(item.id, activeId));
  const title = activeItem?.children?.find((child) => child.id === activeId)?.label ?? activeItem?.label ?? "Không gian làm việc";

  useEffect(() => {
    // Restore after hydration; this preference is independent of classic UI.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(window.sessionStorage.getItem("ohriise-focus-collapsed") === "1");
    function keyboard(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault(); setMobileOpen(false); setToolsOpen(false); setCommandOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, []);

  useEffect(() => {
    function popstate() {
      const next = normalizeFocusModule(new URLSearchParams(window.location.search).get("module") ?? "home");
      if (iam.hasUnsavedDraft && !staysInFocusDraft(activeId, next, iam.assignmentDraft?.accountId, draftTemplateId)) {
        // Restore the current URL before asking; cancel keeps both URL and view.
        window.history.pushState(null, "", focusHref(activeId));
        setPending({ kind: "navigate", id: next });
        return;
      }
      setActiveId(next);
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      if (iam.hasUnsavedDraft) event.preventDefault();
    }
    window.addEventListener("popstate", popstate);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("popstate", popstate);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [activeId, iam.hasUnsavedDraft, iam.assignmentDraft?.accountId, draftTemplateId]);

  useEffect(() => {
    main.current?.scrollTo({ top: 0, left: 0 });
    (heading.current ?? main.current)?.focus({ preventScroll: true });
  }, [activeId, session.id]);

  function perform(action: PendingAction) {
    setMobileOpen(false);
    if (action.kind === "signout") { onSignOut(); return; }
    const next = action.kind === "persona" ? "home" : normalizeFocusModule(action.id);
    if (action.kind === "persona") setPersona(action.id);
    setActiveId(next);
    if (window.location.pathname + window.location.search !== focusHref(next)) window.history.pushState(null, "", focusHref(next));
  }

  function request(action: PendingAction) {
    const sameDraft = action.kind === "navigate" && staysInFocusDraft(activeId, normalizeFocusModule(action.id), iam.assignmentDraft?.accountId, draftTemplateId);
    if (iam.hasUnsavedDraft && !sameDraft) { setPending(action); return; }
    perform(action);
  }

  function navigate(id: string) { request({ kind: "navigate", id }); }
  function toggleCollapsed() {
    setCollapsed((value) => { window.sessionStorage.setItem("ohriise-focus-collapsed", value ? "0" : "1"); return !value; });
  }
  const renderTitle = (action?: React.ReactNode) => <WorkspacePageTitle moduleId={activeId} title={title} group={activeGroup?.label} icon={activeItem?.icon} headingRef={heading} action={action} />;
  const probationOwnsTitle = activeId === "hr-probation" && activeItem?.id === activeId;
  const sidebarProps = {
    activeId, groups, onNavigate: navigate,
    onCommand: () => { setMobileOpen(false); setCommandOpen(true); }, onTools: () => { setMobileOpen(false); setToolsOpen(true); },
    onPersona: (id: PersonaId) => request({ kind: "persona", id }),
    onSignOut: () => request({ kind: "signout" }),
  };

  return <div className={`${styles.shell} ${collapsed ? styles.collapsed : ""}`}>
    <a className={styles.skipLink} href="#focus-content">Đến nội dung chính</a>
    <button className={`${styles.smallButton} ${styles.mobileMenu}`} onClick={() => setMobileOpen(true)} aria-label="Mở điều hướng" aria-expanded={mobileOpen}><Menu size={20} /></button>
    <aside className={styles.desktopSidebar} aria-label="Điều hướng Focus"><FocusSidebar {...sidebarProps} collapsed={collapsed} onCollapse={toggleCollapsed} /></aside>
    <main id="focus-content" ref={main} className={styles.main} tabIndex={-1}>
      <div className={styles.content}>
        {activeId !== "home" && !probationOwnsTitle && renderTitle()}
        <div className={styles.workspace} key={`${session.id}-${activeId}-${clock.mode}`}>
          <ModuleVisualProvider moduleId={activeId}>{activeId === "home" ? <EmployeeHome onNavigate={navigate} /> : <ModuleWorkspace renderTitle={probationOwnsTitle ? renderTitle : undefined} moduleId={activeId} onHome={() => navigate("home")} onNavigate={navigate} />}</ModuleVisualProvider>
        </div>
      </div>
    </main>
    <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}><Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.mobileSidebar} aria-describedby={undefined}>
        <Dialog.Title className="sr-only">Điều hướng Focus</Dialog.Title>
        <Dialog.Close className={styles.drawerClose} aria-label="Đóng điều hướng"><X size={18} /></Dialog.Close>
        <FocusSidebar {...sidebarProps} />
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
    <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} onNavigate={navigate} />
    <FocusTools open={toolsOpen} onOpenChange={setToolsOpen} onReset={() => { iam.discardAssignment(); iam.discardTemplateDraft(); perform({ kind: "navigate", id: "home" }); }} />
    <Dialog.Root open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}><Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.modal}>
        <Dialog.Title>Bạn có thay đổi chưa lưu</Dialog.Title>
        <Dialog.Description>Lưu hoặc hủy bản nháp phân quyền trước khi rời không gian này.</Dialog.Description>
        <div className={styles.modalActions}>
          <button className="secondary-button" onClick={() => setPending(null)}>Tiếp tục chỉnh sửa</button>
          <button className="secondary-button" onClick={() => { iam.discardAssignment(); iam.discardTemplateDraft(); if (pending) perform(pending); setPending(null); }}>Hủy thay đổi & rời đi</button>
          <button className="primary-button" onClick={async () => { if (iam.templateDraft && !await iam.saveTemplateDraft()) { toast.error("Điền tên và mã mẫu quyền trước khi lưu."); return; } if (iam.assignmentDraft && !await iam.applyAssignment()) return; if (pending) perform(pending); setPending(null); }}>Lưu & rời đi</button>
        </div>
      </Dialog.Content>
    </Dialog.Portal></Dialog.Root>
  </div>;
}
