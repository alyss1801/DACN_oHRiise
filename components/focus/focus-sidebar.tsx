"use client";

import { useId, useState } from "react";
import Image from "next/image";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Bell, Check, ChevronDown, ExternalLink, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Search, Settings2, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { ScopeFilter } from "@/components/scope-filter";
import { useSession } from "@/features/session/session-context";
import { useHrDemo } from "@/features/hr/hr-demo-context";
import { useDemoData } from "@/features/demo/demo-data-context";
import { personaEmployeeIds } from "@/lib/authorization/demo-identity";
import type { PersonaId } from "@/lib/authorization/types";
import type { NavGroup } from "@/lib/navigation";
import { classicHref, isFocusItemActive } from "./navigation";
import styles from "./focus.module.css";

type Props = {
  activeId: string; groups: NavGroup[]; collapsed?: boolean; onCollapse?: () => void;
  onNavigate: (id: string) => void; onCommand: () => void; onTools: () => void;
  onPersona: (id: PersonaId) => void; onSignOut: () => void;
};

export function FocusSidebar({ activeId, groups, collapsed = false, onCollapse, onNavigate, onCommand, onTools, onPersona, onSignOut }: Props) {
  const { session, personas, backendUser } = useSession();
  const { employees } = useHrDemo();
  const { wfhReportStatus } = useDemoData();
  const { resolvedTheme, setTheme } = useTheme();
  const person = employees.find((item) => item.id === (session.employeeId ?? personaEmployeeIds[session.id]));
  const [selection, setSelection] = useState<{ label: string; activeId: string; persona: string } | null>(null);
  const activeGroup = groups.find((group) => group.items.some((item) => isFocusItemActive(item.id, activeId))) ?? groups[0];
  const selectedGroup = selection?.activeId === activeId && selection.persona === session.id ? groups.find((group) => group.label === selection.label) ?? activeGroup : activeGroup;
  const selectId = useId();
  const menuClass = `${styles.menu} ${styles.personaMenu}`;

  return <div className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ""}`}>
    <div className={styles.brandRow}>
      <button className={styles.brand} onClick={() => onNavigate("home")} aria-label="Về tổng quan">
        <Image src="/assets/brand/ohriise-icon.png" alt="" width={30} height={30} unoptimized />
        <span>oHRiise<span className={styles.focusLabel}>FOCUS</span></span>
      </button>
      {onCollapse && <button className={styles.smallButton} onClick={onCollapse} aria-label={collapsed ? "Mở rộng điều hướng" : "Thu gọn điều hướng"} title={collapsed ? "Mở rộng điều hướng" : "Thu gọn điều hướng"}>{collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button>}
    </div>
    <button className={styles.search} onClick={onCommand} aria-label="Tìm kiếm module và tác vụ" title="Tìm kiếm · Ctrl/Cmd K"><Search size={17} /><span>Tìm kiếm nhanh</span><kbd>⌘ K</kbd></button>
    <div className={styles.groupPicker}>
      {collapsed ? <DropdownMenu.Root><DropdownMenu.Trigger className={styles.smallButton} aria-label="Chọn nhóm nghiệp vụ" title="Chọn nhóm nghiệp vụ"><ChevronDown size={18} /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className={styles.menu} side="right" sideOffset={12}>{groups.map((group) => <DropdownMenu.Item key={group.label} className={styles.menuItem} onSelect={() => setSelection({ label: group.label, activeId, persona: session.id })}>{group.label}{selectedGroup?.label === group.label && <Check size={14} />}</DropdownMenu.Item>)}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root> : <>
        <label htmlFor={selectId}>KHÔNG GIAN</label>
        <div className={styles.selectWrap}><select id={selectId} value={selectedGroup?.label ?? ""} onChange={(event) => setSelection({ label: event.target.value, activeId, persona: session.id })}>{groups.map((group) => <option key={group.label} value={group.label}>{group.label}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></div>
      </>}
    </div>
    <ScopeFilter className={styles.scopeFilter} />
    <nav className={styles.nav} aria-label="Module trong không gian">
      {selectedGroup?.items.map((item) => {
        const Icon = item.icon;
        const active = isFocusItemActive(item.id, activeId) || item.children?.some((child) => child.id === activeId);
        const badge = item.id === "ai-wfh" && wfhReportStatus === "submitted" ? undefined : item.badge;
        return <div key={item.id}>
          <button className={`${styles.navItem} ${active ? styles.active : ""}`} onClick={() => onNavigate(item.id)} aria-current={active ? "page" : undefined} aria-label={item.label} title={collapsed ? item.label : undefined}><Icon size={18} strokeWidth={1.85} aria-hidden="true" /><span>{item.label}</span>{badge && <b>{badge}</b>}</button>
          {active && item.children && !collapsed && <div className={styles.subnav}>{item.children.map((child) => <button key={child.id} onClick={() => onNavigate(child.id)} aria-current={child.id === activeId ? "page" : undefined} className={child.id === activeId ? styles.subActive : ""}>{child.label}</button>)}</div>}
          {active && item.children && collapsed && <DropdownMenu.Root><DropdownMenu.Trigger className={styles.smallButton} aria-label="Mở các mục WFH" title="Các mục WFH"><ChevronDown size={14} /></DropdownMenu.Trigger><DropdownMenu.Portal><DropdownMenu.Content className={styles.menu} side="right" sideOffset={12}>{item.children.map((child) => <DropdownMenu.Item key={child.id} className={styles.menuItem} onSelect={() => onNavigate(child.id)}>{child.label}</DropdownMenu.Item>)}</DropdownMenu.Content></DropdownMenu.Portal></DropdownMenu.Root>}
        </div>;
      })}
    </nav>
    <div className={styles.sidebarBottom}>
      <div className={styles.utilities}>
        <button className={styles.smallButton} onClick={() => onNavigate("notifications")} aria-label="Thông báo" title="Thông báo"><Bell size={17} /></button>
        <button className={styles.smallButton} onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")} aria-label="Đổi sáng tối" title="Đổi sáng tối">{resolvedTheme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button>
        <button className={styles.smallButton} onClick={onTools} aria-label="Công cụ demo" title="Công cụ demo"><Settings2 size={17} /></button>
        <a className={styles.smallButton} href={classicHref(activeId)} target="_blank" rel="noopener noreferrer" aria-label="Mở demo hiện tại trong tab mới" title="Mở demo hiện tại"><ExternalLink size={16} /></a>
      </div>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className={styles.persona} aria-label={`Tài khoản: ${session.label}`} title={collapsed ? `${person?.name ?? session.label}` : undefined}>
          <span className={styles.avatar}>{person?.initials ?? session.shortLabel}</span><span className={styles.personaCopy}><strong>{person?.name ?? session.label}</strong><small>{session.label}</small></span><ChevronDown size={14} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className={menuClass} side="right" sideOffset={12} align="end">
          <DropdownMenu.Label className={styles.menuLabel}>TÀI KHOẢN ĐANG ĐĂNG NHẬP</DropdownMenu.Label>
          {!backendUser && personas.map((persona) => <DropdownMenu.Item className={styles.menuItem} key={persona.id} onSelect={() => onPersona(persona.id)}><span>{persona.label}</span>{persona.id === session.id && <Check size={15} />}</DropdownMenu.Item>)}
          <DropdownMenu.Item className={styles.menuItem} onSelect={onSignOut}><LogOut size={15} />Đăng xuất</DropdownMenu.Item>
        </DropdownMenu.Content></DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  </div>;
}
