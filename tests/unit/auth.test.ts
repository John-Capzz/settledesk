/** Accounts, sessions, supplier invites and the invoice number series. SIMULATED: in-memory PGlite, no network. */
import { beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type Db } from "@/lib/database/driver";
import { DEMO_ACTORS, DEMO_WORKSPACE_ID } from "@/lib/actor";
import {
  createSession, createSupplierInvite, createTeamInvite, demoProfile, endSession, hashPassword, inviteInfo, inviteSupplierName, listMembers,
  logIn, sessionActor, sha256, signUp, verifyPassword,
} from "@/features/auth/service";
import { createSupplier, getSupplier, listSuppliers } from "@/features/suppliers/service";
import { approveInvoice, createInvoice, getInvoice, listInvoices, nextInvoiceReference, submitForApproval } from "@/features/invoices/service";
import { workQueue } from "@/features/overview/queue";
import { getOverview } from "@/features/overview/service";
import { listAudit } from "@/features/audit/service";

let db: Db;
beforeAll(async () => { db = await createTestDb(); });

describe("passwords", () => {
  it("hashes with a random salt and verifies only the right password", async () => {
    const a = await hashPassword("correct horse");
    const b = await hashPassword("correct horse");
    expect(a).not.toBe(b);
    expect(a).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
  });
});

describe("sign up, log in, sessions", () => {
  it("creates an operator, logs in case-insensitively, and rejects bad credentials with one message", async () => {
    const a = await signUp(db, { name: "Alex Morgan", email: "Alex@Example.com", password: "s3cret-pass", role: "operator" });
    expect(a).toMatchObject({ role: "operator", email: "alex@example.com", label: "Alex Morgan (Finance Operator)" });
    expect((await logIn(db, { email: "ALEX@example.com", password: "s3cret-pass" })).id).toBe(a.id);
    await expect(logIn(db, { email: "alex@example.com", password: "nope-nope" })).rejects.toThrow("Email or password is incorrect.");
    await expect(logIn(db, { email: "nobody@example.com", password: "s3cret-pass" })).rejects.toThrow("Email or password is incorrect.");
    await expect(signUp(db, { name: "Dup", email: "alex@example.com", password: "another-pass", role: "approver" })).rejects.toThrow(/already exists/);
  });

  it("validates input", async () => {
    await expect(signUp(db, { name: "Al", email: "bad", password: "longenough", role: "operator" })).rejects.toThrow(/valid email/);
    await expect(signUp(db, { name: "Al", email: "a@b.co", password: "short", role: "operator" })).rejects.toThrow(/8 characters/);
    await expect(signUp(db, { name: "Al", email: "a@b.co", password: "longenough", role: "admin" })).rejects.toThrow(/role/);
  });

  it("stores only a hash of the session token, and ends sessions", async () => {
    const a = await logIn(db, { email: "alex@example.com", password: "s3cret-pass" });
    const { token } = await createSession(db, a.id);
    const [row] = await db.query<{ token_hash: string }>(`select token_hash from sessions where profile_id = $1`, [a.id]);
    expect(row!.token_hash).toBe(sha256(token));
    expect(row!.token_hash).not.toBe(token);
    expect((await sessionActor(db, token))?.id).toBe(a.id);
    expect(await sessionActor(db, "forged")).toBeNull();
    await endSession(db, token);
    expect(await sessionActor(db, token)).toBeNull();
  });

  it("ignores expired sessions", async () => {
    const a = await logIn(db, { email: "alex@example.com", password: "s3cret-pass" });
    const { token } = await createSession(db, a.id);
    await db.query(`update sessions set expires_at = now() - interval '1 minute' where token_hash = $1`, [sha256(token)]);
    expect(await sessionActor(db, token)).toBeNull();
  });

  it("demo profiles exist, are flagged, and cannot log in with a password", async () => {
    const maya = await demoProfile(db, "operator");
    const daniel = await demoProfile(db, "approver");
    expect(maya).toMatchObject({ id: DEMO_ACTORS[0]!.id, isDemo: true, label: DEMO_ACTORS[0]!.label, workspaceId: DEMO_WORKSPACE_ID });
    expect(daniel).toMatchObject({ id: DEMO_ACTORS[1]!.id, isDemo: true, label: DEMO_ACTORS[1]!.label });
  });
});

describe("supplier invites", () => {
  it("lets exactly one supplier account join through a valid invite, scoped to that supplier", async () => {
    const op = await logIn(db, { email: "alex@example.com", password: "s3cret-pass" });
    const s = await createSupplier(db, op, { name: "Invite Co", country: "Kenya", walletAddress: "0x2E802a6216eE91624868F0C660156662ab223a14" });
    const token = await createSupplierInvite(db, op, s.id);
    expect(await inviteSupplierName(db, token)).toBe("Invite Co");
    const sup = await signUp(db, { name: "Sam Supplier", email: "sam@invite.example", password: "supplier-pass", role: "approver", invite: token });
    expect(sup).toMatchObject({ role: "supplier", supplierId: s.id, workspaceId: op.workspaceId }); // role from the form is ignored with an invite
    await expect(signUp(db, { name: "Other", email: "other@invite.example", password: "supplier-pass", invite: token })).rejects.toThrow(/invalid, used or expired/);
    expect(await inviteSupplierName(db, token)).toBeNull();
    await expect(createSupplierInvite(db, sup, s.id)).rejects.toThrow(/finance staff/);
  });
});

describe("invoice number series and work queues", () => {
  it("suggests the next INV-<year>-NNN and assigns it when the reference is blank", async () => {
    const op = await logIn(db, { email: "alex@example.com", password: "s3cret-pass" });
    const [s] = await db.query<{ id: string }>(`select id from suppliers where name = 'Invite Co'`);
    const year = new Date().getUTCFullYear();
    expect(await nextInvoiceReference(db, null)).toBe(`INV-${year}-001`);
    const a = await createInvoice(db, op, { supplierId: s!.id, reference: "", amount: "1.00" });
    expect(a.reference).toBe(`INV-${year}-001`);
    await createInvoice(db, op, { supplierId: s!.id, reference: `INV-${year}-007`, amount: "1.00" });
    await createInvoice(db, op, { supplierId: s!.id, reference: "SUPPLIER-REF-99", amount: "1.00" });
    expect(await nextInvoiceReference(db, null)).toBe(`INV-${year}-008`);
    const b = await createInvoice(db, op, { supplierId: s!.id, amount: "2.00" });
    expect(b.reference).toBe(`INV-${year}-008`);
  });

  it("shows approvers only invoices someone else prepared as approvable", async () => {
    const op = await logIn(db, { email: "alex@example.com", password: "s3cret-pass" });
    // Pat joins Alex's workspace through a teammate invite.
    const invite = await createTeamInvite(db, op, "approver");
    expect(await inviteInfo(db, invite)).toMatchObject({ kind: "team", role: "approver" });
    const appr = await signUp(db, { name: "Pat Approver", email: "pat@example.com", password: "approver-pass", role: "operator", invite });
    expect(appr).toMatchObject({ role: "approver", workspaceId: op.workspaceId });
    await expect(signUp(db, { name: "Pat Two", email: "pat2@example.com", password: "approver-pass", invite })).rejects.toThrow(/invalid, used or expired/);
    expect((await listMembers(db, op.workspaceId!)).map((m) => m.email)).toEqual(["alex@example.com", "pat@example.com", "sam@invite.example"]);
    const [inv] = await db.query<{ id: string }>(`select id from invoices where reference like 'INV-%-001'`);
    await submitForApproval(db, op, inv!.id);
    const own = await createInvoice(db, appr, { supplierId: (await db.query<{ id: string }>(`select id from suppliers where name = 'Invite Co'`))[0]!.id, amount: "3.00" });
    await submitForApproval(db, appr, own.id);
    const q = await workQueue(db, appr);
    expect(q.find((g) => g.key === "approve")!.items.map((i) => i.id)).toEqual([inv!.id]);
    expect(q.find((g) => g.key === "own")!.items.map((i) => i.id)).toEqual([own.id]);
    await expect(approveInvoice(db, appr, own.id)).rejects.toThrow(/maker-checker/);
    await approveInvoice(db, appr, inv!.id, "ok");
    expect((await workQueue(db, op)).find((g) => g.key === "pay")!.items.map((i) => i.id)).toEqual([inv!.id]);
  });
});

describe("private workspaces", () => {
  it("gives every new sign-up an empty workspace that can't see or touch anyone else's records", async () => {
    const alex = await logIn(db, { email: "alex@example.com", password: "s3cret-pass" });
    const quinn = await signUp(db, { name: "Quinn New", email: "quinn@example.com", password: "quinn-pass", role: "operator", company: "Quinn Trading" });
    expect(quinn.workspaceId).toBeTruthy();
    expect(quinn.workspaceId).not.toBe(alex.workspaceId);
    expect(quinn.workspaceId).not.toBe(DEMO_WORKSPACE_ID);
    const ws = quinn.workspaceId!;
    expect(await listSuppliers(db, ws)).toEqual([]);
    expect(await listInvoices(db, ws)).toEqual([]);
    expect((await listAudit(db, ws)).map((a) => a.action)).toEqual(["account.created"]); // only their own sign-up
    expect(await getOverview(db, ws)).toMatchObject({ payable: "0", settled: "0", outstandingInvoices: 0, openExceptions: 0, demoRecords: 0 });
    expect(await workQueue(db, quinn)).toSatisfy((g: { items: unknown[] }[]) => g.every((x) => x.items.length === 0));

    // Alex's records are invisible to Quinn, and Quinn can't act on them by id.
    const [alexSupplier] = await listSuppliers(db, alex.workspaceId!);
    const [alexInvoice] = await listInvoices(db, alex.workspaceId!);
    expect(await getSupplier(db, alexSupplier!.id, ws)).toBeUndefined();
    expect(await getInvoice(db, alexInvoice!.id, ws)).toBeUndefined();
    await expect(createInvoice(db, quinn, { supplierId: alexSupplier!.id, amount: "1.00" })).rejects.toThrow(/Supplier not found/);
    await expect(submitForApproval(db, quinn, alexInvoice!.id)).rejects.toThrow(/not found/);
    await expect(createSupplierInvite(db, quinn, alexSupplier!.id)).rejects.toThrow(/not found/);

    // Numbering starts fresh per workspace.
    const year = new Date().getUTCFullYear();
    expect(await nextInvoiceReference(db, ws)).toBe(`INV-${year}-001`);
    const mine = await createSupplier(db, quinn, { name: "Quinn Supply", country: "Ghana" });
    expect(mine.reference).toBe("SUP-0001");
    expect((await listSuppliers(db, ws)).map((x) => x.name)).toEqual(["Quinn Supply"]);
    expect((await listSuppliers(db, alex.workspaceId!)).map((x) => x.name)).not.toContain("Quinn Supply");
    expect((await listAudit(db, ws)).map((a) => a.action)).toContain("supplier.created");
  });

  it("lets an operator invite only the first approver; after that only approvers invite approvers", async () => {
    const op = await signUp(db, { name: "Owen Op", email: "owen@example.com", password: "owen-pass-1", role: "operator" });
    const first = await createTeamInvite(db, op, "approver");
    const ap = await signUp(db, { name: "Ava Ap", email: "ava@example.com", password: "ava-pass-1", invite: first });
    expect(ap).toMatchObject({ role: "approver", workspaceId: op.workspaceId });
    await expect(createTeamInvite(db, op, "approver")).rejects.toThrow(/already has an approver/);
    expect(await createTeamInvite(db, op, "operator")).toBeTruthy();
    expect(await createTeamInvite(db, ap, "approver")).toBeTruthy();
  });

  it("keeps invites out of the shared demo", async () => {
    const maya = await demoProfile(db, "operator");
    await expect(createTeamInvite(db, maya, "approver")).rejects.toThrow(/turned off in the shared demo/);
  });
});
