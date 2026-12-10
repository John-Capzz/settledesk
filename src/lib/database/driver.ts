import { migrations } from "./migrations";

export interface Queryable {
  /** Parameterised query ($1, $2 ...). Returns rows. */
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Multi-statement SQL without parameters (migrations). */
  exec(text: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Run fn inside a transaction. Throwing rolls back. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  kind: "pglite" | "postgres";
}

/** bigint -> string so drivers serialise exact NUMERIC values. */
function norm(params: unknown[] = []): unknown[] {
  return params.map((p) => (typeof p === "bigint" ? p.toString() : p));
}

async function pglite(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) (await import("node:fs")).mkdirSync(dataDir, { recursive: true });
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  await pg.waitReady;
  type Q = { query: typeof pg.query; exec: typeof pg.exec };
  const wrap = (q: Q): Queryable => ({
    async query<T>(text: string, params?: unknown[]) {
      const r = await q.query<T>(text, norm(params));
      return r.rows;
    },
    async exec(text: string) {
      await q.exec(text);
    },
  });
  return {
    kind: "pglite",
    ...wrap(pg),
    tx: (fn) => pg.transaction((t) => fn(wrap(t as unknown as Q))),
    close: () => pg.close(),
  };
}

async function postgresJs(url: string): Promise<Db> {
  const { default: postgres } = await import("postgres");
  // prepare:false keeps it compatible with Supabase's transaction pooler (port 6543).
  const sql = postgres(url, { prepare: false, max: 5, types: { bigint: postgres.BigInt } });
  type Unsafe = { unsafe: (t: string, p?: never[]) => Promise<unknown> };
  const wrap = (s: Unsafe): Queryable => ({
    async query<T>(text: string, params?: unknown[]) {
      return (await s.unsafe(text, norm(params) as never[])) as unknown as T[];
    },
    async exec(text: string) {
      await s.unsafe(text);
    },
  });
  return {
    kind: "postgres",
    ...wrap(sql as unknown as Unsafe),
    tx: (fn) => sql.begin((t) => fn(wrap(t as unknown as Unsafe))) as unknown as Promise<never>,
    close: () => sql.end(),
  };
}

export async function migrate(db: Queryable & { tx: Db["tx"] }): Promise<string[]> {
  await db.query(`create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await db.query<{ id: string }>(`select id from schema_migrations`)).map((r) => r.id));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.tx(async (q) => {
      // Multi-statement SQL: send without parameters.
      await q.exec(m.sql);
      await q.query(`insert into schema_migrations (id) values ($1)`, [m.id]);
    });
    applied.push(m.id);
  }
  return applied;
}

export async function createDb(url?: string, opts: { memory?: boolean } = {}): Promise<Db> {
  const d = url ? await postgresJs(url) : await pglite(opts.memory ? undefined : process.env.PGLITE_DIR || "./.data/pglite");
  await migrate(d);
  return d;
}

/** Isolated in-memory database for tests. */
export function createTestDb(): Promise<Db> {
  return createDb(undefined, { memory: true });
}
