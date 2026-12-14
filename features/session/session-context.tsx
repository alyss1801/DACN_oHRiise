"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { getPersona, personas } from "@/lib/authorization/personas";
import { can, fieldVisibility } from "@/lib/authorization/engine";
import { applyAdminAccess, type AdminAccessProfile } from "@/lib/authorization/admin-access";
import type { Action, EffectiveSession, PersonaId, ScopeType } from "@/lib/authorization/types";
import { useBackendIdentity } from "@/components/authenticated-application";
import type { DemoUser } from "@/lib/backend-demo/types";

type SessionContextValue = {
  backendUser?: DemoUser;
  session: ReturnType<typeof getPersona>;
  personas: typeof personas;
  setPersona: (id: PersonaId) => void;
  setAccessProfiles: (profiles: Partial<Record<PersonaId, AdminAccessProfile>>) => void;
  dataScope: ScopeType;
  availableDataScopes: ScopeType[];
  setDataScope: (scope: ScopeType) => void;
  can: (resource: string, action?: Action) => boolean;
  fieldVisibility: (field: string) => ReturnType<typeof fieldVisibility>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const identity = useBackendIdentity();
  const [chosenPersona, setPersonaId] = useState<PersonaId>("employee");
  const personaId: PersonaId = identity ? ({ employee: "employee", "team-lead": "team-lead", hr: "hr-total", admin: "system-admin" } as const)[identity.user.role] : chosenPersona;
  const [dataScope, setDataScopeState] = useState<ScopeType | null>(null);
  const [accessProfiles, setAccessProfilesState] = useState<Partial<Record<PersonaId, AdminAccessProfile>>>({});
  const baseSession = useMemo<EffectiveSession>(() => {
    if (!identity) return applyAdminAccess(getPersona(personaId), accessProfiles[personaId]);
    const { user } = identity;
    return { ...applyAdminAccess(getPersona(personaId), { employeeId: user.employeeId, status: "active", scope: user.scope.type, target: user.scope.target, branch: user.branch, department: user.department, allowedCodes: user.allowedCodes }), employeeId: user.employeeId, governance: user.governance };
  }, [personaId, accessProfiles, identity]);
  const availableDataScopes = useMemo(() => scopesForPersona(personaId, baseSession.effectiveScope), [baseSession.effectiveScope, personaId]);
  const activeDataScope = dataScope && availableDataScopes.includes(dataScope) ? dataScope : baseSession.effectiveScope;
  const session = useMemo(() => ({ ...baseSession, effectiveScope: activeDataScope }), [activeDataScope, baseSession]);

  const switchPersona = useCallback((id: PersonaId) => {
    if (identity) return;
    const next = getPersona(id);
    setPersonaId(next.id);
    setDataScopeState(accessProfiles[next.id]?.scope ?? next.effectiveScope);
  }, [accessProfiles, identity]);

  const setAccessProfiles = useCallback((next: Partial<Record<PersonaId, AdminAccessProfile>>) => {
    setAccessProfilesState((current) => JSON.stringify(current) === JSON.stringify(next) ? current : next);
  }, []);

  const setDataScope = useCallback((scope: ScopeType) => {
    if (availableDataScopes.includes(scope)) setDataScopeState(scope);
  }, [availableDataScopes]);

  const value = useMemo<SessionContextValue>(
    () => ({
      session,
      backendUser: identity?.user,
      personas,
      setPersona: switchPersona,
      setAccessProfiles,
      dataScope: activeDataScope,
      availableDataScopes,
      setDataScope,
      can: (resource, action = "view") => can(session, resource, action),
      fieldVisibility: (field) => fieldVisibility(session, field),
    }),
    [activeDataScope, availableDataScopes, session, setDataScope, setAccessProfiles, switchPersona, identity],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

function scopesForPersona(personaId: PersonaId, fallback: ScopeType): ScopeType[] {
  if (personaId === "team-lead") return fallback === "team" || fallback === "department" || fallback === "branch" ? ["self", fallback] : [fallback];
  if (personaId === "hr-total") return fallback === "company" ? ["self", "department", "branch", "company"] : fallback === "branch" ? ["self", "branch"] : fallback === "department" ? ["self", "department"] : [fallback];
  return [fallback];
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside SessionProvider");
  return context;
}
