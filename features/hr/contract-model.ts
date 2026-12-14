import type { HrContract } from "./hr-demo-data";

export function effectiveContractStatus(contract: HrContract, today: string): HrContract["status"] {
  if (contract.document !== "verified" && contract.document !== "demo") return "draft";
  if (contract.endsAt && contract.endsAt < today) return "expired";
  return contract.startsAt > today ? "scheduled" : "active";
}

export function hasVerifiedActiveContract(contracts: HrContract[], employeeId: string, today: string): boolean {
  return contracts.some(contract => contract.employeeId === employeeId && contract.document === "verified" && effectiveContractStatus(contract, today) === "active");
}

export function contractSecondsRemaining(endsAt: HrContract["endsAt"], now: Date): number | null {
  if (!endsAt) return null;
  // A date-only contract remains effective through its last day in Vietnam.
  const expiresAt = Date.parse(`${endsAt}T00:00:00+07:00`) + 86_400_000;
  const milliseconds = expiresAt - now.getTime();
  return Number.isFinite(milliseconds) ? Math.max(0, Math.ceil(milliseconds / 1000)) : null;
}

export function recordPaperSignature(contract: HrContract, evidence: string, at: string): HrContract | null {
  if (contract.document !== "missing" || evidence.trim().length < 8) return null;
  return { ...contract, document: "paper-signed", signedAt: at, signedEvidence: evidence.trim() };
}

export function verifyPaperSignature(contract: HrContract, actor: string, evidence: string, at: string, today: string): HrContract | null {
  if (contract.document !== "paper-signed" || !actor || evidence.trim().length < 8) return null;
  const next: HrContract = { ...contract, document: "verified", verifiedAt: at, verifiedBy: actor, verificationEvidence: evidence.trim(), signedEvidence: contract.signedEvidence ?? evidence.trim() };
  return { ...next, status: effectiveContractStatus(next, today) };
}
