import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

/**
 * DATABASE_URL is validated on FIRST USE, not at import time, so
 * `next build` (which imports route modules but never queries) works
 * without the env var. The first real query throws a clear error.
 */
const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

function createPool(): Pool {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required (set it in .env — see .env.example)");
  }
  if (!globalForDb.__arenaNextJsPostgresqlPool) {
    globalForDb.__arenaNextJsPostgresqlPool = new Pool({ connectionString: databaseUrl });
  }
  return globalForDb.__arenaNextJsPostgresqlPool;
}

type Db = ReturnType<typeof drizzle>;

let cached: Db | undefined;

/**
 * Lazy proxy: importing this module never touches the database or env;
 * the first property access builds the real drizzle client (and validates
 * DATABASE_URL). Method calls are bound to the client so chaining works.
 */
export const db = new Proxy({} as Db, {
  get(_target, prop) {
    if (!cached) cached = drizzle(createPool());
    const value = Reflect.get(cached as object, prop, cached) as unknown;
    return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(cached) : value;
  },
});

/** Underlying pg pool (lazily created like `db`). */
export function getPool(): Pool {
  return createPool();
}
