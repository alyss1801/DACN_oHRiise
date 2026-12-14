// Focus owns its URL format. Shared workspaces only receive onNavigate(moduleId).
export function normalizeFocusModule(id: string) {
  const aliases: Record<string, string> = {
    accounts: "access/users", permissions: "access/templates",
    "access-reviews": "access/reviews", delegation: "access/delegation",
    wfh: "approvals", leave: "approvals", expenses: "approvals",
    "daily-report": "ai-wfh-session",
  };
  return Object.hasOwn(aliases, id) ? aliases[id] : (id || "home");
}

export function focusHref(id: string) {
  const moduleId = normalizeFocusModule(id);
  return moduleId === "home" ? "/focus" : `/focus?module=${encodeURIComponent(moduleId)}`;
}

export function classicHref(id: string) {
  const moduleId = normalizeFocusModule(id);
  return moduleId.startsWith("access/") ? `/admin/${moduleId}` : moduleId === "home" ? "/" : `/?module=${encodeURIComponent(moduleId)}`;
}

export function isFocusItemActive(itemId: string, activeId: string) {
  const workspaceId = activeId.replace(/^attendance\//, "attendance-records/");
  return itemId === workspaceId || (itemId === "access/users" && workspaceId.startsWith("access/")) || workspaceId.startsWith(`${itemId}/`) || (itemId === "ai-wfh" && workspaceId.startsWith("ai-wfh-"));
}

export function staysInFocusDraft(from: string, to: string, accountId?: string, templateId?: string) {
  const assignment = accountId ? `access/assignments/${accountId}` : null;
  const within = (id: string, base: string) => id === base || id.startsWith(`${base}/`);
  if (assignment && within(from, assignment) && within(to, assignment)) return true;
  const template = templateId ? `access/templates/${templateId}` : null;
  return Boolean(template && within(from, template) && within(to, template));
}
