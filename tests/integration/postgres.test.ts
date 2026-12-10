/**
 * REAL POSTGRES (deployment driver, postgres.js). Skipped unless TEST_PG_URL points at a server where the user may
 * create databases, e.g. TEST_PG_URL=postgres://postgres:pw@127.0.0.1:55432/postgres npm run test:pg
 * Creates a throwaway database, then drops it.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { createDb, type Db } from "@/lib/database/driver";
import { migrations } from "@/lib/database/migrations";
import { loadDemoScenarios } from "@/features/demo/scenarios";
import { listExceptions } from "@/features/exceptions/service";
import { findInvoiceByReference } from "@/features/invoices/service";
import { RulesProvider } from "@/features/assistant/rules";

const BASE = process.env.TEST_PG_URL;
const NAME = `settledesk_it_${Date.now()}`;
const urlFor = (db: string) => { const u = new URL(BASE!); u.pathname = `/${db}`; return u.toString(); };

describe.skipIf(!BASE)("postgres.js driver against real Postgres", () => {
  const dbs: Db[] = [];
  beforeAll(async () => {
    const admin = postgres(BASE!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${NAME} encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0`);
    await admin.end();
  });
  afterAll(async () => {
    for (const d of dbs) await d.close().catch(() => {});
    const admin = postgres(BASE!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`drop database if exists ${NAME} with (force)`);
    await admin.end();
  });

  it("concurrent cold starts migrate exactly once", async () => {
    const res = await Promise.allSettled([1, 2, 3, 4].map(() => createDb(urlFor(NAME))));
    for (const r of res) if (r.status === "fulfilled") dbs.push(r.value);
    expect(res.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
    const rows = await dbs[0]!.query<{ id: string }>(`select id from schema_migrations order by id`);
    expect(rows.map((r) => r.id)).toEqual(migrations.map((m) => m.id));
    expect((await dbs[0]!.query<{ n: number }>(`select count(*)::int as n from profiles`))[0]!.n).toBe(2);
  });

  it("runs the full demo exception scenarios through the real services", async () => {
    const d = dbs[0]!;
    expect(await loadDemoScenarios(d)).toHaveLength(7);
    expect((await listExceptions(d, null, { open: true })).length).toBeGreaterThanOrEqual(7);
    expect((await findInvoiceByReference(d, "DEMO-PART-01", null))?.status).toBe("partially_paid");
    expect((await findInvoiceByReference(d, "DEMO-SYNC-01", null))?.status).toBe("paid");
  });

  it("keeps the audit log append-only", async () => {
    await expect(dbs[0]!.query(`delete from audit_logs`)).rejects.toThrow();
    await expect(dbs[0]!.query(`update audit_logs set summary = 'x'`)).rejects.toThrow();
  });

  it("answers assistant questions from Postgres records", async () => {
    const a = await new RulesProvider().answer("Why isn't DEMO-PART-01 reconciled?", { q: dbs[0]!, ws: null });
    expect(a.text).toMatch(/1\.20 tUSD8 is still outstanding/);
  });
});
