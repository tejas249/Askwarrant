import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { config } from "./config";

export interface Db {
  kind: "pg" | "pglite";
  /** The underlying PGlite instance (pglite only); used to serve it over the Postgres wire protocol. */
  raw?: any;
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

const SCHEMA = () => fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");

async function makePglite(dir: string | undefined): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { vector } = await import("@electric-sql/pglite-pgvector");
  if (dir) fs.mkdirSync(path.dirname(dir), { recursive: true });
  const pg = new PGlite(dir ?? "memory://", { extensions: { vector } });
  await pg.waitReady;
  type Q = { query: (sql: string, params?: any[]) => Promise<{ rows: any[] }> };
  const wrap = (q: Q): Pick<Db, "query"> => ({
    query: async (sql, params) => ({ rows: (await q.query(sql, params as any[])).rows }),
  });
  const db: Db = {
    kind: "pglite",
    raw: pg,
    ...wrap(pg),
    exec: async (sql) => { await pg.exec(sql); },
    tx: (fn) => pg.transaction(async (t) => fn({ ...db, ...wrap(t as any), tx: (f) => f(db) })),
    close: () => pg.close(),
  };
  return db;
}

export async function makePg(url: string): Promise<Db> {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: url, max: 10 });
  const wrapClient = (c: { query: (s: string, p?: unknown[]) => Promise<{ rows: any[] }> }): Db => {
    const self: Db = {
      kind: "pg",
      query: async (sql, params) => ({ rows: (await c.query(sql, params)).rows }),
      exec: async (sql) => { await c.query(sql); },
      tx: (fn) => fn(self),
      close: async () => {},
    };
    return self;
  };
  return {
    ...wrapClient(pool),
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn(wrapClient(client));
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** In-memory database for tests and the eval runner. Schema applied. */
export async function createMemoryDb(): Promise<Db> {
  const db = await makePglite(undefined);
  await db.exec(SCHEMA());
  return db;
}

/**
 * Applies the schema unless this exact version already has been, so a cold start costs one query rather
 * than a run of ALTER TABLE locks. The lock stops two servers starting together from colliding.
 */
export async function applySchema(db: Db): Promise<boolean> {
  const sql = SCHEMA(), hash = crypto.createHash("sha256").update(sql).digest("hex");
  const seen = async () => {
    if (!(await db.query<{ t: string | null }>("SELECT to_regclass('schema_state')::text AS t")).rows[0].t) return false;
    return (await db.query("SELECT 1 FROM schema_state WHERE hash=$1", [hash])).rows.length > 0;
  };
  if (await seen()) return false;
  // Several statements in one call run as one transaction, so this is all or nothing.
  await db.exec(`SELECT pg_advisory_xact_lock(727001);\n${sql}
    CREATE TABLE IF NOT EXISTS schema_state (hash text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO schema_state (hash) VALUES ('${hash}') ON CONFLICT DO NOTHING;`);
  return true;
}

const g = globalThis as unknown as { __awDb?: Promise<Db> };

/** Process-wide singleton (survives Next.js dev HMR). Applies schema on first use. */
export function getDb(): Promise<Db> {
  if (!g.__awDb) {
    g.__awDb = (async () => {
      const db = config.databaseUrl ? await makePg(config.databaseUrl) : await makePglite(config.pgliteDir);
      await applySchema(db);
      return db;
    })();
    // A failed start is retried by the next request instead of being remembered.
    g.__awDb.catch(() => { g.__awDb = undefined; });
  }
  return g.__awDb;
}

export function setDbForTests(db: Promise<Db>) { g.__awDb = db; }

export const vec = (v: number[]) => `[${v.join(",")}]`;
