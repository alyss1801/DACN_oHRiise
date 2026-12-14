"use client";

// Legacy import kept compatible with the manual recruitment workspace.
import { useRouter } from "next/navigation";
import { HrRecruitmentWorkspace } from "./hr-recruitment-core";
export function AiCvWorkspace() { const router = useRouter(); return <HrRecruitmentWorkspace moduleId="ai-cv" onNavigate={(id) => { router.push(`/sandbox?module=${encodeURIComponent(id.replace(/^ai-cv/, "recruitment"))}`); }} />; }
