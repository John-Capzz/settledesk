/**
 * Who is acting. DEMO IDENTITY, NOT AUTHENTICATION: the header lets you switch between the seeded
 * operator and approver so maker-checker controls can be demonstrated. See docs/decisions.md (D9).
 */
export type Role = "admin" | "approver" | "operator" | "viewer";

export interface Actor {
  id: string;
  label: string;
  role: Role;
}

export const DEMO_ACTORS: Actor[] = [
  { id: "00000000-0000-4000-8000-000000000001", label: "Maya Chen (Finance Operator)", role: "operator" },
  { id: "00000000-0000-4000-8000-000000000002", label: "Daniel Okafor (Finance Approver)", role: "approver" },
];

/** For system processes (verification, reconciliation, scanner). */
export const SYSTEM_ACTOR: Actor = { id: "", label: "SettleDesk system", role: "admin" };

export function canApprove(a: Actor) {
  return a.role === "approver" || a.role === "admin";
}
