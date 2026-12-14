"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "@radix-ui/react-dialog";
import { Bell, Check, ChevronDown, Clock3, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from "lucide-react";
import { useTheme } from "next-themes";
import { BrandMark } from "@/components/brand-mark";
import { isFocusItemActive } from "@/components/focus/navigation";
import { ScopeFilter } from "@/components/scope-filter";
import { useDemoData } from "@/features/demo/demo-data-context";
import { useSession } from "@/features/session/session-context";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import { navigationFor } from "@/lib/navigation";
import { cn } from "@/lib/utils";

type SidebarProps = {
  activeId: string;
  onNavigate: (id: string) => void;
  mobile?: boolean;
  onSignOut: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onCommand: () => void;
  onTools?: () => void;
};

export function Sidebar({ activeId, onNavigate, mobile = false, onSignOut, collapsed, onToggleCollapsed, onCommand, onTools }: SidebarProps) {
  const { session, personas, setPersona, backendUser } = useSession();
  const { employees } = useHrDemo();
  const person = employees.find((item) => item.id === (session.employeeId ?? personaEmployeeIds[session.id]));
  const { wfhReportStatus } = useDemoData();
  const { resolvedTheme, setTheme } = useTheme();
  const groups = navigationFor(session);

  return (
    <>
      <div className="sidebar-brand-row">
        <button type="button" className="sidebar-brand" onClick={() => onNavigate("home")} aria-label="Về tổng quan oHRiise"><BrandMark compact /><span>oHRiise</span></button>
        {mobile ? (
          <Dialog.Close className="icon-button sidebar-drawer-close" aria-label="Đóng menu"><X size={18} strokeWidth={1.5} /></Dialog.Close>
        ) : (
          <button className="sidebar-collapse-button" onClick={onToggleCollapsed} aria-label={collapsed ? "Mở rộng thanh điều hướng" : "Thu gọn thanh điều hướng"} title={collapsed ? "Mở rộng" : "Thu gọn"}>{collapsed ? <PanelLeftOpen size={17} strokeWidth={1.5} /> : <PanelLeftClose size={17} strokeWidth={1.5} />}</button>
        )}
      </div>

      <button className="sidebar-search" type="button" onClick={onCommand} aria-label="Tìm kiếm" aria-keyshortcuts="Control+K Meta+K" title="Tìm kiếm (Ctrl/⌘ K)"><Search size={16} strokeWidth={1.6} /><span>Tìm nhanh</span><kbd>Ctrl K</kbd></button>
      <ScopeFilter />

      <nav className="sidebar-nav" aria-label="Điều hướng chính">
        {groups.map((group) => (
          <div className="nav-group" key={group.label}>
            <div className="nav-group-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const parentActive = isFocusItemActive(item.id, activeId) || item.children?.some((child) => child.id === activeId);
              const itemBadge = item.id === "ai-wfh" && wfhReportStatus === "submitted" ? undefined : item.badge;
              return (
                <div className={cn("nav-item-cluster", parentActive && "is-expanded")} key={item.id}>
                  <button className={cn("nav-item", parentActive && "is-active")} onClick={() => onNavigate(item.id)} aria-label={item.label} aria-current={parentActive ? "page" : undefined} title={collapsed ? item.label : undefined}>
                    <Icon size={17} strokeWidth={1.85} aria-hidden="true" />
                    <span>{item.label}</span>
                    {itemBadge && <b>{itemBadge}</b>}
                  </button>
                  {item.children && parentActive && <div className="nav-subitems">{item.children.map((child) => {
                    const childBadge = child.id === "ai-wfh-session" && wfhReportStatus === "submitted" ? undefined : child.badge;
                    return <button key={child.id} className={cn("nav-subitem", activeId === child.id && "is-active")} onClick={() => onNavigate(child.id)}><span>{child.label}</span>{childBadge && <b>{childBadge}</b>}</button>;
                  })}</div>}
                </div>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <div className="sidebar-tools">
          {onTools && <button className="icon-button" type="button" onClick={onTools} aria-label="Đồng hồ nghiệp vụ" title="Đồng hồ nghiệp vụ"><Clock3 size={17} strokeWidth={1.5} /></button>}
          <button className="icon-button" type="button" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")} aria-label="Đổi giao diện" title="Đổi giao diện">{resolvedTheme === "dark" ? <Sun size={17} strokeWidth={1.5} /> : <Moon size={17} strokeWidth={1.5} />}</button>
          <button className="icon-button" type="button" onClick={() => onNavigate("notifications")} aria-label="Thông báo" title="Thông báo"><Bell size={17} strokeWidth={1.5} /></button>
        </div>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button className="persona-trigger">
              <div className="avatar">{session.shortLabel}</div>
              <div className="persona-copy"><strong>{person?.name ?? session.label}</strong><span>{session.label}</span></div>
              <ChevronDown size={15} strokeWidth={1.5} />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content className="persona-menu" side={mobile ? "top" : "right"} sideOffset={12} align={mobile ? "start" : "end"}>
              <div className="persona-menu-head">
                <span>{backendUser ? "TÀI KHOẢN ĐANG ĐĂNG NHẬP" : "GÓC NHÌN DEMO"}</span>
              </div>
              {!backendUser && personas.map((persona) => (
                <DropdownMenu.Item key={persona.id} className="persona-option" onSelect={() => setPersona(persona.id)}>
                  <div className="avatar avatar-sm">{persona.shortLabel}</div>
                  <div><strong>{persona.label}</strong><span>{persona.description}</span></div>
                  {persona.id === session.id && <Check size={15} strokeWidth={1.5} />}
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Item className="persona-option sign-out-option" onSelect={onSignOut}>
                <LogOut size={16} strokeWidth={1.5} /><strong>Đăng xuất</strong>
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
    </>
  );
}
