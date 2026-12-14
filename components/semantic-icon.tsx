import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type IconTone = "emerald" | "amber" | "blue" | "rose" | "violet";

export function moduleIconTone(moduleId: string): IconTone {
  const root = moduleId.split("/")[0];
  if (/wfh/.test(root) || ["email", "notifications", "daily-report"].includes(root)) return "blue";
  if (/leave|time-off/.test(root)) return "rose";
  if (/overtime|swap|expense/.test(root)) return "amber";
  if (/attendance|timesheet|schedule|calendar|misa-sync/.test(root)) return "emerald";
  return "violet";
}

export function SemanticIcon({ icon: Icon, tone = "violet", size = 20, className }: {
  icon: LucideIcon;
  tone?: IconTone;
  size?: number;
  className?: string;
}) {
  return (
    <span className={cn("semantic-icon", className)} data-tone={tone} aria-hidden="true">
      <Icon size={size} strokeWidth={2} />
    </span>
  );
}
