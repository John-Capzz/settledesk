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
  // Serverless: Vercel suspends the instance between requests, and a pooled socket left open across a
  // suspension can come back dead and hang every query (the whole site, since the layout queries).
  // Close idle connections quickly, recycle them, fail fast on connect, and let Vercel release the
  // pool before suspending.
  const sql = postgres(url, {
    prepare: false, max: 5, onnotice: () => {}, types: { bigint: postgres.BigInt },
    idle_timeout: 10, max_lifetime: 60 * 5, connect_timeout: 10,
  });
  if (process.env.VERCEL) {
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(sql);
  }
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

/** Arbitrary constant for pg_advisory_xact_lock: serialises migrations across concurrent cold starts. */
const MIGRATION_LOCK = 4400544005;

export async function migrate(db: Queryable & { tx: Db["tx"] }): Promise<string[]> {
  // Bootstrap under the lock too: concurrent "create table if not exists" can collide in the catalog.
  await db.tx(async (q) => {
    await q.query(`select pg_advisory_xact_lock($1)`, [MIGRATION_LOCK]);
    await q.query(`create table if not exists schema_migrations (id text primary key, applied_at timestamptz not null default now())`);
    await q.query(`alter table schema_migrations enable row level security`);
  });
  const done = new Set((await db.query<{ id: string }>(`select id from schema_migrations`)).map((r) => r.id));
  const applied: string[] = [];
  for (const m of migrations) {
    if (done.has(m.id)) continue;
    await db.tx(async (q) => {
      // Another instance may be migrating right now: take the lock, then re-check.
      await q.query(`select pg_advisory_xact_lock($1)`, [MIGRATION_LOCK]);
      if ((await q.query(`select 1 from schema_migrations where id = $1`, [m.id])).length) return;
      // Multi-statement SQL: send without parameters.
      await q.exec(m.sql);
      await q.query(`insert into schema_migrations (id) values ($1)`, [m.id]);
      applied.push(m.id);
    });
  }
  return applied;
}

export async function createDb(url?: string, opts: { memory?: boolean } = {}): Promise<Db> {
  if (!url && !opts.memory && process.env.VERCEL) {
    throw new Error("DATABASE_URL is not set. On Vercel, SettleDesk needs a Postgres connection string (e.g. Supabase); the embedded PGlite store only works locally.");
  }
  const d = url ? await postgresJs(url) : await pglite(opts.memory ? undefined : process.env.PGLITE_DIR || "./.data/pglite");
  if (d.kind === "postgres") {
    const [enc] = await d.query<{ e: string }>(`select pg_encoding_to_char(encoding) as e from pg_database where datname = current_database()`);
    if (enc?.e !== "UTF8") { await d.close(); throw new Error(`The database encoding is ${enc?.e}; SettleDesk needs a UTF8 database (Supabase databases are UTF8).`); }
  }
  await migrate(d);
  return d;
}

/** Isolated in-memory database for tests. */
export function createTestDb(): Promise<Db> {
  return createDb(undefined, { memory: true });
}
