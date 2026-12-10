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
  g.__settledeskDb ??= createDb(process.env.DATABASE_URL);
  return g.__settledeskDb;
}

export type { Db, Queryable } from "./driver";
