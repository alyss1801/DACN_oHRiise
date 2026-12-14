"use client";

import { useEffect, useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ThemeProvider } from "next-themes";
import { CalendarCheck, Mail, Menu } from "lucide-react";
import { Toaster } from "sonner";
import { CommandMenu } from "./command-menu";
import { AuthenticatedApplication } from "./authenticated-application";
import { ModuleWorkspace } from "./module-workspace";
import { Sidebar } from "./layout/sidebar";
import { isFocusItemActive } from "./focus/navigation";
import { EmployeeHome } from "@/features/dashboard/employee-home";
import { DemoDataProvider } from "@/features/demo/demo-data-context";
import { useDemoData } from "@/features/demo/demo-data-context";
import { DemoClockProvider, useDemoClock } from "@/features/demo/demo-clock-context";
import { IamProvider, useIam } from "@/features/admin/iam/iam-context";
import { HrDemoProvider, useHrDemo } from "@/features/hr/hr-demo-context";
import { LeaveDemoProvider, useLeaveDemo } from "@/features/leave/leave-demo-context";
import { WfhDemoProvider, useWfhDemo } from "@/features/wfh/wfh-demo-context";
import { CommunicationsProvider, useCommunications } from "@/features/communications/communications-context";
import { FormField, ModuleVisualProvider, WorkspacePageTitle, WorkflowDialog } from "@/features/employee/workspace-frame";
import { SessionProvider, useSession } from "@/features/session/session-context";
import { IamSessionBridge } from "@/features/session/iam-session-bridge";
import { navigationFor } from "@/lib/navigation";

export function ProductDemo({ initialModule = "home", sandbox = true, mobileDemo = false }: { initialModule?: string; sandbox?: boolean; mobileDemo?: boolean }) {

  return (
    <AuthenticatedApplication>{(user, logout) => mobileDemo && user.role !== "employee" && user.role !== "hr" ? (
      <main className="fatal-state"><h1>Chọn tài khoản demo</h1><p>Đăng nhập bằng tài khoản Nhân viên hoặc HR để dùng bản mobile.</p><button className="primary-button" onClick={logout}>Đăng xuất</button></main>
    ) : <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
      <DemoClockProvider><DemoDataProvider><WfhDemoProvider>
        <SessionProvider>
          <HrDemoProvider><CommunicationsProvider><LeaveDemoProvider><IamProvider>
            <IamSessionBridge />
            <AuthenticatedProduct key={user.id} initialModule={initialModule} sandbox={sandbox} onSignOut={logout} mobileDemo={mobileDemo} />
            <Toaster theme="light" position="bottom-right" richColors closeButton />
          </IamProvider></LeaveDemoProvider></CommunicationsProvider></HrDemoProvider>
        </SessionProvider>
      </WfhDemoProvider></DemoDataProvider></DemoClockProvider>
    </ThemeProvider>}</AuthenticatedApplication>
  );
}

function AuthenticatedProduct({ initialModule, onSignOut, sandbox, mobileDemo }: { initialModule: string; onSignOut: () => void; sandbox: boolean; mobileDemo: boolean }) {
  const { session, backendUser } = useSession();
  const { resetHrDemo } = useHrDemo();
  const { resetLeaveDemo } = useLeaveDemo();
  const { resetWfhDemo } = useWfhDemo();
  const { resetBusinessRequests } = useDemoData();
  const { resetCommunicationsDemo } = useCommunications();
  const clock = useDemoClock();
  const { hasUnsavedDraft, assignmentDraft, templateDraft, applyAssignment, discardAssignment, saveTemplateDraft, discardTemplateDraft, resetIamDemo } = useIam();
  const [activeId, setActiveId] = useState(normalizeModuleId(initialModule));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [pendingNavigation, setPendingNavigation] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const groups = useMemo(() => navigationFor(session), [session]);
  const activeGroup = groups.find((group) => group.items.some(matchesModule));
  const activeItem = activeGroup?.items.find(matchesModule);
  const activeTitle = activeItem?.children?.find((item) => item.id === activeId)?.label ?? activeItem?.label ?? "Không gian làm việc";
  const remoteArea = activeId.startsWith("ai-wfh") || activeId === "approvals/wfh/new";
  const interactiveModule = remoteArea || activeId === "email" || activeId === "approvals" || activeId.startsWith("approvals/");

  function matchesModule(item: { id: string; children?: { id: string }[] }) {
    return isFocusItemActive(item.id, activeId) || item.children?.some((child) => child.id === activeId);
  }

  useEffect(() => {
    // Restore the per-tab shell preference after hydration.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSidebarCollapsed(window.sessionStorage.getItem("ohriise-sidebar-collapsed") === "1");
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    function onPopState() {
      const id = moduleFromLocation();
      setActiveId(normalizeModuleId(id));
      setMobileOpen(false);
    }
    window.addEventListener("popstate", onPopState);
    const mobileViewport = window.matchMedia("(max-width: 900px)");
    function onViewportChange(event: MediaQueryListEvent) {
      if (!event.matches) setMobileOpen(false);
    }
    mobileViewport.addEventListener("change", onViewportChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("popstate", onPopState);
      mobileViewport.removeEventListener("change", onViewportChange);
    };
  }, []);

  function navigate(id: string, bypassGuard = false) {
    const nextId = normalizeModuleId(id);
    const sameAssignmentFlow = assignmentDraft && activeId.startsWith(`access/assignments/${assignmentDraft.accountId}`) && nextId.startsWith(`access/assignments/${assignmentDraft.accountId}`);
    const sameTemplateFlow = templateDraft && activeId.startsWith("access/templates/") && nextId.startsWith("access/templates/");
    if (!bypassGuard && hasUnsavedDraft && !sameAssignmentFlow && !sameTemplateFlow) {
      setPendingNavigation(nextId);
      return;
    }
    setActiveId(nextId);
    const nextUrl = mobileDemo ? (nextId === "home" ? "/mobile" : `/mobile?module=${encodeURIComponent(nextId)}`)
      : sandbox ? `/sandbox?module=${encodeURIComponent(nextId)}` : nextId.startsWith("access/") ? `/admin/${nextId}` : nextId === "home" ? "/" : `/?module=${encodeURIComponent(nextId)}`;
    window.history.pushState({ module: nextId }, "", nextUrl);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function toggleSidebar() {
    setSidebarCollapsed((current) => {
      const next = !current;
      window.sessionStorage.setItem("ohriise-sidebar-collapsed", next ? "1" : "0");
      return next;
    });
  }

  function changeToolsOpen(open: boolean) {
    setToolsOpen(open);
    if (!open) setConfirmReset(false);
  }

  function resetDemo() {
    resetHrDemo();
    resetLeaveDemo();
    resetBusinessRequests();
    resetWfhDemo();
    resetIamDemo();
    resetCommunicationsDemo();
    changeToolsOpen(false);
    setMobileOpen(false);
    navigate("home", true);
  }

  function navigateFromMenu(id: string) {
    navigate(id);
    setMobileOpen(false);
  }

  const renderTitle = (action?: React.ReactNode) => <WorkspacePageTitle moduleId={activeId} title={activeTitle} group={activeGroup?.label} icon={activeItem?.icon} action={action} />;
  const probationOwnsTitle = activeId === "hr-probation" && activeItem?.id === activeId;
  const sidebarProps = {
    activeId,
    onSignOut,
    onToggleCollapsed: toggleSidebar,
    onCommand: () => setCommandOpen(true),
    onTools: mobileDemo ? undefined : () => changeToolsOpen(true),
  };
  const workspace = activeId === "home" ? <EmployeeHome onNavigate={navigate} mobileDemo={mobileDemo} />
    : <ModuleWorkspace renderTitle={probationOwnsTitle ? renderTitle : undefined} moduleId={activeId} onHome={() => navigate("home")} onNavigate={navigate} mobileDemo={mobileDemo} />;

  return (
    <div className={`app-shell${sidebarCollapsed ? " sidebar-is-collapsed" : ""}${mobileDemo ? " mobile-full-shell" : ""}`}>
      <a className="workspace-skip" href="#workspace-content">Đến nội dung chính</a>
      <aside className={`sidebar desktop-sidebar${sidebarCollapsed ? " is-collapsed" : ""}`}>
        <Sidebar {...sidebarProps} onNavigate={navigate} collapsed={sidebarCollapsed} />
      </aside>
      <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        {mobileDemo ? <nav className="mobile-full-dock" aria-label="Điều hướng nhanh">
          <Dialog.Trigger className="mobile-full-dock-button" aria-label="Mở danh sách phân hệ"><Menu size={20} aria-hidden="true" /> Phân hệ</Dialog.Trigger>
          <button className="mobile-full-dock-button" aria-current={remoteArea ? "page" : undefined} onClick={() => navigate("ai-wfh")}><CalendarCheck size={20} aria-hidden="true" /> Đơn WFH</button>
          <button className="mobile-full-dock-button" aria-current={activeId === "email" ? "page" : undefined} onClick={() => navigate("email")}><Mail size={20} aria-hidden="true" /> Email</button>
        </nav> : <Dialog.Trigger className="icon-button mobile-menu-button" aria-label="Mở menu"><Menu size={21} strokeWidth={1.5} /></Dialog.Trigger>}
        <Dialog.Overlay className="dialog-overlay sidebar-scrim" />
        <Dialog.Content className="sidebar sidebar-drawer" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Điều hướng oHRiise</Dialog.Title>
          <Sidebar {...sidebarProps} onNavigate={navigateFromMenu} collapsed={false} mobile />
        </Dialog.Content>
      </Dialog.Root>
      <div className="app-main">
        <main id="workspace-content" className="page-content" tabIndex={-1}>
          {activeId !== "home" && !probationOwnsTitle && renderTitle()}
          {pendingNavigation && <section className="iam-navigation-guard"><div><strong>Bạn có thay đổi chưa lưu</strong><span>Lưu hoặc hủy bản nháp trước khi rời khỏi không gian hiện tại.</span></div><button className="secondary-button" onClick={() => setPendingNavigation(null)}>Tiếp tục chỉnh sửa</button><button className="secondary-button" onClick={() => { discardAssignment(); discardTemplateDraft(); const target = pendingNavigation; setPendingNavigation(null); navigate(target, true); }}>Hủy thay đổi & rời đi</button><button className="primary-button" onClick={async () => { if (assignmentDraft && !await applyAssignment()) return; if (templateDraft && !await saveTemplateDraft()) return; const target = pendingNavigation; setPendingNavigation(null); navigate(target, true); }}>Lưu & rời đi</button></section>}
          <div className="route-stage" key={`${activeId}-${clock.mode}`}>
            <ModuleVisualProvider moduleId={activeId}>{mobileDemo && !interactiveModule && activeId !== "home"
              ? <fieldset className="mobile-module-preview" disabled aria-label="Xem giao diện phân hệ">{workspace}</fieldset>
              : workspace}</ModuleVisualProvider>
          </div>
        </main>
      </div>
      <CommandMenu open={commandOpen} onOpenChange={setCommandOpen} onNavigate={navigateFromMenu} />
      <WorkflowDialog open={toolsOpen} onOpenChange={changeToolsOpen} title="Đồng hồ nghiệp vụ" description={`Ngày nghiệp vụ hiện tại: ${clock.businessDate}`} footer={
        confirmReset ? <><button className="secondary-button" onClick={() => setConfirmReset(false)}>Hủy</button><button className="primary-button" onClick={resetDemo}>Xác nhận đặt lại</button></> :
          session.id === "system-admin" ? <button className="secondary-button" onClick={() => setConfirmReset(true)}>Đặt lại dữ liệu mẫu cục bộ</button> :
            <button className="secondary-button" onClick={() => changeToolsOpen(false)}>Xong</button>
      }>
        <div className="demo-clock-fields">
          <FormField label="Chế độ"><select value={clock.mode} disabled={Boolean(backendUser)} onChange={(event) => clock.setMode(event.target.value as "scenario" | "real")}><option value="scenario">Ngày kịch bản</option><option value="real">Thời gian thực</option></select></FormField>
          {clock.mode === "scenario" && <FormField label="Ngày kịch bản"><input type="date" value={clock.scenarioDate} onChange={(event) => clock.setScenarioDate(event.target.value)} /></FormField>}
          {confirmReset && <p role="status">Chỉ đặt lại dữ liệu mô phỏng cục bộ. Tài khoản, quyền, đơn WFH và bản nháp AI trên máy chủ được giữ nguyên.</p>}
        </div>
      </WorkflowDialog>
    </div>
  );
}

function normalizeModuleId(id: string) {
  if (id === "accounts") return "access/users";
  if (id === "permissions") return "access/templates";
  if (id === "access-reviews") return "access/reviews";
  if (id === "delegation") return "access/delegation";
  if (id === "wfh" || id === "leave" || id === "expenses") return "approvals";
  if (id === "daily-report") return "ai-wfh-session";
  return id;
}

function moduleFromLocation() {
  if (window.location.pathname.startsWith("/admin/access")) return window.location.pathname.replace(/^\/admin\//, "").replace(/\/$/, "") || "access/users";
  return new URLSearchParams(window.location.search).get("module") ?? "home";
}
