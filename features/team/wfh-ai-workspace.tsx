"use client";

// Preserve old imports while using the ordinary WFH request/report flow.
import { useRouter } from "next/navigation";
import { WfhWorkspace } from "@/features/wfh/wfh-workspace";
export function WfhAiWorkspace({ initialSection = "overview", onNavigate }: { initialSection?: "overview" | "session" | "history"; personalView?: boolean; onNavigate?: (id: string) => void }) { const router = useRouter(); return <WfhWorkspace moduleId={`ai-wfh-${initialSection}`} onNavigate={onNavigate ?? ((id) => { router.push(`/sandbox?module=${encodeURIComponent(id)}`); })} />; }
