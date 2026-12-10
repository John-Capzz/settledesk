/**
 * Accounts and sessions. Email + password, no third-party auth service.
 *  - Passwords: scrypt (Node built-in) with a per-user random salt; compared in constant time.
 *  - Sessions: a random 32-byte token in an httpOnly cookie; the database stores only its SHA-256,
 *    so a database leak does not yield usable sessions.
 *  - Supplier accounts exist only through a one-time invite link created by the payer.
 * Business rules only; cookies are handled in lib/actor-server.ts.
 */
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import type { Db, Queryable } from "@/lib/database/driver";
import { DomainError } from "@/lib/errors";
import { inWorkspace, ROLE_TITLE, type Actor, type Role } from "@/lib/actor";
import { recordAudit } from "@/features/audit/service";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const SESSION_DAYS = 14;
const INVITE_DAYS = 14;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 64, SCRYPT);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  const [alg, s, k] = (stored ?? "").split("$");
  if (alg !== "scrypt" || !s || !k) {
    await scrypt(pw, randomBytes(16), 64, SCRYPT); // same cost when the account doesn't exist
    return false;
  }
  const expected = Buffer.from(k, "base64");
  const got = await scrypt(pw, Buffer.from(s, "base64"), expected.length, SCRYPT);
  return timingSafeEqual(got, expected);
}

export const sha256 = (t: string) => createHash("sha256").update(t).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

interface ProfileRow {
  id: string; name: string | null; display_name: string; role: Role; email: string | null;
  password_hash: string | null; supplier_id: string | null; is_demo: boolean; workspace_id: string;
}

export function toActor(p: ProfileRow): Actor {
  const name = p.name ?? p.display_name.split(" (")[0]!;
  return { id: p.id, name, label: `${name} (${ROLE_TITLE[p.role]})`, role: p.role, email: p.email, isDemo: p.is_demo, supplierId: p.supplier_id, workspaceId: p.workspace_id };
}

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(200);
const password = z.string().min(8, "Use at least 8 characters for your password.").max(200);
const SignUp = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  email,
  password,
  role: z.enum(["operator", "approver"], { message: "Choose your role." }),
  company: z.string().trim().max(80).optional(),
});

interface InviteRow { kind: "supplier" | "team"; supplier_id: string | null; role: "operator" | "approver" | null; workspace_id: string }

/**
 * Sign-up. Without an invite: a new private workspace, with the chosen role (operator or approver).
 * With a supplier invite: a read-only supplier account in the inviting workspace.
 * With a team invite: joins the inviting workspace with the invited role.
 */
export async function signUp(q: Queryable & { tx: Db["tx"] },
  input: { name?: string; email?: string; password?: string; role?: string; invite?: string; company?: string }): Promise<Actor> {
  const invite = input.invite?.trim();
  const parsed = SignUp.safeParse({ ...input, role: invite ? "operator" : input.role, company: input.company || undefined });
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]!.message);
  const { name, email: mail, password: pw } = parsed.data;
  const hash = await hashPassword(pw);

  return q.tx(async (t) => {
    const [taken] = await t.query(`select 1 from profiles where lower(email) = $1`, [mail]);
    if (taken) throw new DomainError("An account with this email already exists. Log in instead.");
    let role: Role = parsed.data.role;
    let supplierId: string | null = null;
    let workspaceId: string;
    let via = "";
    if (invite) {
      const [inv] = await t.query<InviteRow>(
        `select kind, supplier_id, role, workspace_id from supplier_invites
         where token_hash = $1 and used_at is null and expires_at > now() for update`, [sha256(invite)]);
      if (!inv) throw new DomainError("This invite link is invalid, used or expired. Ask for a new one.");
      workspaceId = inv.workspace_id;
      if (inv.kind === "supplier") { role = "supplier"; supplierId = inv.supplier_id; via = " through a supplier invite"; }
      else { role = inv.role!; via = " through a teammate invite"; }
    } else {
      const [w] = await t.query<{ id: string }>(`insert into workspaces (name) values ($1) returning id`,
        [parsed.data.company || `${name}'s workspace`]);
      workspaceId = w!.id;
    }
    const [p] = await t.query<ProfileRow>(
      `insert into profiles (display_name, name, role, email, password_hash, supplier_id, workspace_id)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [`${name} (${ROLE_TITLE[role]})`, name, role, mail, hash, supplierId, workspaceId]);
    const actor = toActor(p!);
    if (invite) {
      await t.query(`update supplier_invites set used_at = now(), used_by = $2 where token_hash = $1`, [sha256(invite), actor.id]);
    }
    await recordAudit(t, actor, { action: "account.created", entityType: "profile", entityId: actor.id,
      summary: `${actor.label} signed up${via}`, data: { role, supplier_id: supplierId } });
    return actor;
  });
}

export async function logIn(q: Queryable, input: { email?: string; password?: string }): Promise<Actor> {
  const mail = email.safeParse(input.email ?? "");
  const [p] = mail.success ? await q.query<ProfileRow>(`select * from profiles where lower(email) = $1`, [mail.data]) : [];
  const ok = await verifyPassword(input.password ?? "", p?.password_hash);
  if (!p || !ok) throw new DomainError("Email or password is incorrect.");
  return toActor(p);
}

/** Creates a session and returns the raw token for the cookie. */
export async function createSession(q: Queryable, profileId: string): Promise<{ token: string; expires: Date }> {
  const token = newToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await q.query(`insert into sessions (token_hash, profile_id, expires_at) values ($1, $2, $3)`, [sha256(token), profileId, expires.toISOString()]);
  return { token, expires };
}

export async function sessionActor(q: Queryable, token: string | undefined): Promise<Actor | null> {
  if (!token) return null;
  const [p] = await q.query<ProfileRow>(
    `select p.* from sessions s join profiles p on p.id = s.profile_id where s.token_hash = $1 and s.expires_at > now()`, [sha256(token)]);
  return p ? toActor(p) : null;
}

export async function endSession(q: Queryable, token: string | undefined) {
  if (token) await q.query(`delete from sessions where token_hash = $1`, [sha256(token)]);
}

/** Demo profiles (no password). Only reachable through "Try the demo". */
export async function demoProfile(q: Queryable, role: "operator" | "approver"): Promise<Actor> {
  const [p] = await q.query<ProfileRow>(`select * from profiles where is_demo and role = $1 order by id limit 1`, [role]);
  if (!p) throw new DomainError("Demo profiles are missing.");
  return toActor(p);
}

/** Payer creates a one-time invite link for a supplier's contact to open the read-only portal. */
export async function createSupplierInvite(q: Queryable, actor: Actor, supplierId: string): Promise<string> {
  if (actor.role === "supplier" || actor.role === "viewer") throw new DomainError("Only finance staff can invite suppliers.", "forbidden");
  if (actor.isDemo) throw new DomainError("Invites are turned off in the shared demo. Sign up to invite your own suppliers.", "forbidden");
  const [s] = await q.query<{ name: string; workspace_id: string }>(`select name, workspace_id from suppliers where id = $1`, [supplierId]);
  if (!s || !inWorkspace(actor, s.workspace_id)) throw new DomainError("Supplier not found.", "not_found");
  const token = newToken();
  await q.query(`insert into supplier_invites (token_hash, supplier_id, created_by, expires_at, kind, workspace_id) values ($1, $2, $3, $4, 'supplier', $5)`,
    [sha256(token), supplierId, actor.id || null, new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(), s.workspace_id]);
  await recordAudit(q, actor, { action: "supplier.portal_invite_created", entityType: "supplier", entityId: supplierId,
    summary: `Created a supplier portal invite for ${s.name} (valid ${INVITE_DAYS} days, single use)` });
  return token;
}

/** A teammate invite into the actor's workspace, e.g. an operator inviting their approver. */
export async function createTeamInvite(q: Queryable, actor: Actor, role: string | undefined): Promise<string> {
  if (actor.role === "supplier" || actor.role === "viewer" || !actor.workspaceId) throw new DomainError("Only finance staff can invite teammates.", "forbidden");
  if (actor.isDemo) throw new DomainError("Invites are turned off in the shared demo. Sign up to build your own team.", "forbidden");
  if (role !== "operator" && role !== "approver") throw new DomainError("Choose the teammate's role.");
  // Maker-checker: an operator could otherwise invite a second identity of their own as approver. Once the workspace
  // has an approver, only an approver can add another; an operator can invite only the first one.
  if (role === "approver" && actor.role !== "approver" && actor.role !== "admin") {
    const [has] = await q.query(`select 1 from profiles where workspace_id = $1 and role in ('approver','admin') limit 1`, [actor.workspaceId]);
    if (has) throw new DomainError("This workspace already has an approver. Ask an approver to invite another one.", "forbidden");
  }
  const token = newToken();
  await q.query(`insert into supplier_invites (token_hash, created_by, expires_at, kind, role, workspace_id) values ($1, $2, $3, 'team', $4, $5)`,
    [sha256(token), actor.id, new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(), role, actor.workspaceId]);
  await recordAudit(q, actor, { action: "workspace.invite_created", entityType: "profile", entityId: actor.id,
    summary: `${actor.label} created a teammate invite (${ROLE_TITLE[role]}, valid ${INVITE_DAYS} days, single use)`, data: { role } });
  return token;
}

export interface InviteInfo { kind: "supplier" | "team"; supplierName: string | null; workspaceName: string; role: string | null }

export async function inviteInfo(q: Queryable, token: string | undefined): Promise<InviteInfo | null> {
  if (!token) return null;
  const [r] = await q.query<{ kind: "supplier" | "team"; supplier_name: string | null; workspace_name: string; role: string | null }>(
    `select i.kind, s.name as supplier_name, w.name as workspace_name, i.role from supplier_invites i
     join workspaces w on w.id = i.workspace_id left join suppliers s on s.id = i.supplier_id
     where i.token_hash = $1 and i.used_at is null and i.expires_at > now()`, [sha256(token)]);
  return r ? { kind: r.kind, supplierName: r.supplier_name, workspaceName: r.workspace_name, role: r.role } : null;
}

/** Kept for the supplier sign-up page and tests. */
export async function inviteSupplierName(q: Queryable, token: string | undefined): Promise<string | null> {
  const i = await inviteInfo(q, token);
  return i?.kind === "supplier" ? i.supplierName : null;
}

export interface Member { id: string; name: string; email: string | null; role: Role; created_at: string }

export async function listMembers(q: Queryable, workspaceId: string): Promise<Member[]> {
  return q.query<Member>(`select id, coalesce(name, split_part(display_name, ' (', 1)) as name, email, role, created_at
    from profiles where workspace_id = $1 order by role = 'supplier', created_at`, [workspaceId]);
}

export async function workspaceName(q: Queryable, workspaceId: string): Promise<string> {
  const [w] = await q.query<{ name: string }>(`select name from workspaces where id = $1`, [workspaceId]);
  return w?.name ?? "Workspace";
}
