/**
 * REAL POSTGRES upgrade path for 0004_workspaces, on a database that already holds pre-workspace records
 * (as production does). Skipped unless TEST_PG_URL is set; see postgres.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { createDb, type Db } from "@/lib/database/driver";
import { migrations } from "@/lib/database/migrations";
import { DEMO_WORKSPACE_ID } from "@/lib/actor";
import { listSuppliers } from "@/features/suppliers/service";
import { listInvoices } from "@/features/invoices/service";
import { listExceptions } from "@/features/exceptions/service";
import { listReconciliation } from "@/features/reconciliation/queries";
import { listAudit } from "@/features/audit/service";

const BASE = process.env.TEST_PG_URL;
const NAME = `settledesk_up_${Date.now()}`;
const urlFor = (db: string) => { const u = new URL(BASE!); u.pathname = `/${db}`; return u.toString(); };
const MAYA = "00000000-0000-4000-8000-000000000001";
const REAL = "11111111-1111-4111-8111-111111111111";
const SUP_USER = "22222222-2222-4222-8222-222222222222";

describe.skipIf(!BASE)("0004_workspaces upgrades a database with existing records", () => {
  let d: Db | undefined;
  beforeAll(async () => {
    const admin = postgres(BASE!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${NAME} encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0`);
    await admin.end();
    // The schema as it was before workspaces, with records made by the demo profile and by a real account.
    const old = postgres(urlFor(NAME), { max: 1, onnotice: () => {} });
    await old.unsafe(`create table schema_migrations (id text primary key, applied_at timestamptz not null default now())`);
    for (const m of migrations.slice(0, migrations.findIndex((x) => x.id === "0004_workspaces"))) {
      await old.unsafe(m.sql);
      await old`insert into schema_migrations (id) values (${m.id})`;
    }
    await old.unsafe(`
      insert into profiles (id, display_name, name, role, email, password_hash) values
        ('${REAL}', 'Ada Real (Finance Operator)', 'Ada Real', 'operator', 'ada@example.com', 'x');
      insert into suppliers (id, reference, name, country, created_by) values
        ('aaaaaaaa-0000-4000-8000-000000000001', 'SUP-0001', 'GlobalParts Ltd', 'Kenya', '${MAYA}'),
        ('aaaaaaaa-0000-4000-8000-000000000002', 'SUP-0002', 'Ada Supplies', 'Ghana', '${REAL}');
      insert into supplier_wallets (id, supplier_id, address) values
        ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '0x2E802a6216eE91624868F0C660156662ab223a14');
      insert into profiles (id, display_name, name, role, email, password_hash, supplier_id) values
        ('${SUP_USER}', 'Sam (Supplier)', 'Sam', 'supplier', 'sam@example.com', 'x', 'aaaaaaaa-0000-4000-8000-000000000001');
      insert into supplier_invites (token_hash, supplier_id, created_by, expires_at) values
        ('h1', 'aaaaaaaa-0000-4000-8000-000000000001', '${MAYA}', now() + interval '1 day');
      insert into invoices (id, supplier_id, reference, amount, token_address, chain_id, created_by) values
        ('cccccccc-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'INV-2026-002', 1000000, '0x456569838f1d43009A91ebA4263147Afd7233483', 44005, '${MAYA}'),
        ('cccccccc-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000002', 'INV-2026-003', 2000000, '0x456569838f1d43009A91ebA4263147Afd7233483', 44005, '${REAL}');
    `);
    await old.unsafe(`
      insert into payment_attempts (id, invoice_id, supplier_id, wallet_id, recipient_address, amount, token_address, chain_id, tx_hash, status) values
        ('dddddddd-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001',
         'bbbbbbbb-0000-4000-8000-000000000001', '0x2E802a6216eE91624868F0C660156662ab223a14', 1000000,
         '0x456569838f1d43009A91ebA4263147Afd7233483', 44005, '0x${"ab".repeat(32)}', 'confirmed');
      insert into verified_transfers (id, chain_id, tx_hash, log_index, block_number, token_address, from_address, to_address, amount, source) values
        ('eeeeeeee-0000-4000-8000-000000000001', 44005, '0x${"ab".repeat(32)}', 0, 5360853, '0x456569838f1d43009A91ebA4263147Afd7233483', '0x1', '0x2', 1000000, 'attempt'),
        ('eeeeeeee-0000-4000-8000-000000000002', 44005, '0x${"cd".repeat(32)}', 0, 5361000, '0x456569838f1d43009A91ebA4263147Afd7233483', '0x3', '0x2', 350000, 'scanner');
      insert into reconciliation_results (id, verified_transfer_id, payment_attempt_id, invoice_id, outcome, received_amount, applied_amount, explanation) values
        ('ffffffff-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'exact', 1000000, 1000000, 'ok');
      insert into reconciliation_results (id, verified_transfer_id, outcome, received_amount, explanation) values
        ('ffffffff-0000-4000-8000-000000000002', 'eeeeeeee-0000-4000-8000-000000000002', 'unmatched', 350000, 'unmatched');
      insert into exceptions (type, severity, title, description, recommended_action, dedupe_key, supplier_id, reconciliation_result_id) values
        ('unmatched_transfer', 'medium', 't', 'd', 'a', 'k1', 'aaaaaaaa-0000-4000-8000-000000000001', 'ffffffff-0000-4000-8000-000000000002');
      insert into audit_logs (actor_label, action, entity_type, entity_id, summary) values
        ('Maya', 'invoice.created', 'invoice', 'cccccccc-0000-4000-8000-000000000001', 'created');
    `);
    await old.end();
  });
  afterAll(async () => {
    await d?.close().catch(() => {});
    const admin = postgres(BASE!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`drop database if exists ${NAME} with (force)`);
    await admin.end();
  });

  it("keeps every existing record in the demo workspace and gives real accounts their own empty workspace", async () => {
    d = await createDb(urlFor(NAME));
    const profiles = await d.query<{ id: string; workspace_id: string }>(`select id, workspace_id from profiles order by id`);
    const ws = Object.fromEntries(profiles.map((p) => [p.id, p.workspace_id]));
    expect(ws[MAYA]).toBe(DEMO_WORKSPACE_ID);
    expect(ws[REAL]).toBe(REAL); // their own, new workspace
    expect(ws[SUP_USER]).toBe(DEMO_WORKSPACE_ID); // follows GlobalParts

    expect((await listSuppliers(d, DEMO_WORKSPACE_ID)).map((s) => s.name).sort()).toEqual(["Ada Supplies", "GlobalParts Ltd"]);
    expect(await listSuppliers(d, REAL)).toEqual([]);
    expect(await listInvoices(d, REAL)).toEqual([]);
    expect((await listInvoices(d, DEMO_WORKSPACE_ID)).length).toBe(2);
    expect((await listReconciliation(d, DEMO_WORKSPACE_ID)).map((r) => r.outcome).sort()).toEqual(["exact", "unmatched"]);
    expect((await listExceptions(d, DEMO_WORKSPACE_ID)).length).toBe(1);
    expect((await listAudit(d, DEMO_WORKSPACE_ID)).map((a) => a.action)).toContain("invoice.created");
    expect(await listAudit(d, REAL)).toEqual([]);
    const [inv] = await d.query<{ workspace_id: string; kind: string }>(`select workspace_id, kind from supplier_invites`);
    expect(inv).toEqual({ workspace_id: DEMO_WORKSPACE_ID, kind: "supplier" });
    const [n] = await d.query<{ n: number }>(`select count(*)::int as n from payment_attempts where workspace_id is null`);
    expect(n!.n).toBe(0);
  });
});
