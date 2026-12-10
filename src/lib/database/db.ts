/**
 * Database access. One small interface over two drivers:
 *  - DATABASE_URL set  -> postgres.js (Supabase or any Postgres). Use for deployment.
 *  - otherwise          -> PGlite, embedded Postgres persisted in ./.data (local dev, zero setup).
 * Tests call createTestDb() for an isolated in-memory database.
 * Server-only. Never import from client components.
 */
import "server-only";
import { createDb, type Db } from "./driver";

const g = globalThis as unknown as { __settledeskDb?: Promise<Db> };

export function db(): Promise<Db> {
  // Don't cache a failed connection: the next request retries.
  g.__settledeskDb ??= createDb(process.env.DATABASE_URL).catch((e) => { g.__settledeskDb = undefined; throw e; });
  return g.__settledeskDb;
}

export type { Db, Queryable } from "./driver";
