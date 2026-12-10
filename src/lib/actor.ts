/**
 * Who is acting. Resolved from the signed-in session (see features/auth). Demo profiles (Maya and
 * Daniel) have no password and are reachable only through "Try the demo".
 */
export type Role = "admin" | "approver" | "operator" | "viewer" | "supplier";

export interface Actor {
  id: string;
  /** Name plus role title, as written to the audit log. */
  label: string;
  role: Role;
  name?: string;
  email?: string | null;
  isDemo?: boolean;
  supplierId?: string | null;
  /** The private workspace this person works in. Empty only for the system actor. */
  workspaceId?: string;
}

/** The shared workspace behind "Try the demo". */
export const DEMO_WORKSPACE_ID = "00000000-0000-4000-8000-0000000000d0";

export const ROLE_TITLE: Record<Role, string> = {
  admin: "Administrator",
  approver: "Finance Approver",
  operator: "Finance Operator",
  viewer: "Viewer",
  supplier: "Supplier",
};

export const DEMO_ACTORS: Actor[] = [
  { id: "00000000-0000-4000-8000-000000000001", label: "Maya Chen (Finance Operator)", role: "operator", name: "Maya Chen", isDemo: true, workspaceId: DEMO_WORKSPACE_ID },
  { id: "00000000-0000-4000-8000-000000000002", label: "Daniel Okafor (Finance Approver)", role: "approver", name: "Daniel Okafor", isDemo: true, workspaceId: DEMO_WORKSPACE_ID },
];

/** For system processes (verification, reconciliation, scanner). */
export const SYSTEM_ACTOR: Actor = { id: "", label: "SettleDesk system", role: "admin" };

export function canApprove(a: Actor) {
  return a.role === "approver" || a.role === "admin";
}

/** People on the paying company's side (everyone except suppliers). */
export function isPayer(a: Actor) {
  return a.role !== "supplier";
}

/** True when the actor may touch a record in this workspace (the system actor works across workspaces). */
export function inWorkspace(a: Actor, workspaceId: string | null | undefined): boolean {
  return !a.workspaceId || a.workspaceId === workspaceId;
}
