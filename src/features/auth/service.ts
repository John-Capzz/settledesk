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
import { ROLE_TITLE, type Actor, type Role } from "@/lib/actor";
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
  password_hash: string | null; supplier_id: string | null; is_demo: boolean;
}

export function toActor(p: ProfileRow): Actor {
  const name = p.name ?? p.display_name.split(" (")[0]!;
  return { id: p.id, name, label: `${name} (${ROLE_TITLE[p.role]})`, role: p.role, email: p.email, isDemo: p.is_demo, supplierId: p.supplier_id };
}

const email = z.string().trim().toLowerCase().email("Enter a valid email address.").max(200);
const password = z.string().min(8, "Use at least 8 characters for your password.").max(200);
const SignUp = z.object({
  name: z.string().trim().min(2, "Enter your name.").max(80),
  email,
  password,
  role: z.enum(["operator", "approver"], { message: "Choose your role." }),
});

/** Payer-side sign-up (operator or approver), or a supplier sign-up when an invite token is given. */
export async function signUp(q: Queryable & { tx: Db["tx"] },
  input: { name?: string; email?: string; password?: string; role?: string; invite?: string }): Promise<Actor> {
  const invite = input.invite?.trim();
  const parsed = SignUp.safeParse({ ...input, role: invite ? "operator" : input.role });
  if (!parsed.success) throw new DomainError(parsed.error.issues[0]!.message);
  const { name, email: mail, password: pw } = parsed.data;
  const hash = await hashPassword(pw);

  return q.tx(async (t) => {
    const [taken] = await t.query(`select 1 from profiles where lower(email) = $1`, [mail]);
    if (taken) throw new DomainError("An account with this email already exists. Log in instead.");
    let role: Role = parsed.data.role;
    let supplierId: string | null = null;
    if (invite) {
      const [inv] = await t.query<{ supplier_id: string }>(
        `select supplier_id from supplier_invites where token_hash = $1 and used_at is null and expires_at > now() for update`, [sha256(invite)]);
      if (!inv) throw new DomainError("This supplier invite link is invalid, used or expired. Ask your customer for a new one.");
      role = "supplier";
      supplierId = inv.supplier_id;
    }
    const [p] = await t.query<ProfileRow>(
      `insert into profiles (display_name, name, role, email, password_hash, supplier_id)
       values ($1, $2, $3, $4, $5, $6) returning *`,
      [`${name} (${ROLE_TITLE[role]})`, name, role, mail, hash, supplierId]);
    const actor = toActor(p!);
    if (invite) {
      await t.query(`update supplier_invites set used_at = now(), used_by = $2 where token_hash = $1`, [sha256(invite), actor.id]);
    }
    await recordAudit(t, actor, { action: "account.created", entityType: "profile", entityId: actor.id,
      summary: `${actor.label} signed up${supplierId ? " through a supplier invite" : ""}`, data: { role, supplier_id: supplierId } });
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
  const [s] = await q.query<{ name: string }>(`select name from suppliers where id = $1`, [supplierId]);
  if (!s) throw new DomainError("Supplier not found.", "not_found");
  const token = newToken();
  await q.query(`insert into supplier_invites (token_hash, supplier_id, created_by, expires_at) values ($1, $2, $3, $4)`,
    [sha256(token), supplierId, actor.id || null, new Date(Date.now() + INVITE_DAYS * 864e5).toISOString()]);
  await recordAudit(q, actor, { action: "supplier.portal_invite_created", entityType: "supplier", entityId: supplierId,
    summary: `Created a supplier portal invite for ${s.name} (valid ${INVITE_DAYS} days, single use)` });
  return token;
}

export async function inviteSupplierName(q: Queryable, token: string | undefined): Promise<string | null> {
  if (!token) return null;
  const [r] = await q.query<{ name: string }>(
    `select s.name from supplier_invites i join suppliers s on s.id = i.supplier_id
     where i.token_hash = $1 and i.used_at is null and i.expires_at > now()`, [sha256(token)]);
  return r?.name ?? null;
}
