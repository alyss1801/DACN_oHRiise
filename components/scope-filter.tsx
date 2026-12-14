"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, ListFilter } from "lucide-react";
import { useSession } from "@/features/session/session-context";
import type { ScopeType } from "@/lib/authorization/types";
import { cn } from "@/lib/utils";

const scopeLabels: Record<ScopeType, string> = {
  self: "Bản thân",
  assigned: "Được phân công",
  team: "Đội ngũ",
  department: "Phòng ban",
  branch: "Chi nhánh",
  company: "Toàn công ty",
};

export function ScopeFilter({ className }: { className?: string }) {
  const { dataScope, availableDataScopes, setDataScope } = useSession();
  if (availableDataScopes.length < 2) return null;

  const scopeLabel = `Phạm vi dữ liệu · ${scopeLabels[dataScope]}`;
  return (
    <div className={cn("sidebar-scope-filter", className)}>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className="sidebar-scope-trigger" aria-label={scopeLabel} title={scopeLabel}>
          <ListFilter size={17} strokeWidth={1.6} aria-hidden="true" />
          <span><small>Phạm vi dữ liệu</small><strong>{scopeLabels[dataScope]}</strong></span>
          <ChevronDown className="sidebar-scope-chevron" size={14} strokeWidth={1.6} aria-hidden="true" />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="sidebar-scope-menu" align="start" sideOffset={6} aria-label="Phạm vi dữ liệu">
            <DropdownMenu.RadioGroup value={dataScope} onValueChange={(value) => setDataScope(value as ScopeType)}>
              {availableDataScopes.map((scope) => (
                <DropdownMenu.RadioItem className="sidebar-scope-option" value={scope} key={scope}>
                  {scopeLabels[scope]}
                  <DropdownMenu.ItemIndicator><Check size={14} aria-hidden="true" /></DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  );
}
