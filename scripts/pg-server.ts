import "./env";
/**
 * Serves a seeded, in-memory Postgres+pgvector (PGlite) over the Postgres wire protocol, so the
 * FastAPI retrieval service and its pytest suite can run against a real connection without Docker.
 *   npm run pg:serve            # listens on 127.0.0.1:54329
 */
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { createMemoryDb } from "../src/lib/db";
import { seedFromFixtures } from "../src/lib/seed";

const port = Number(process.env.PG_PORT ?? 54329);
const db = await createMemoryDb();
await seedFromFixtures(db);
const server = new PGLiteSocketServer({ db: db.raw, port, host: "127.0.0.1", maxConnections: 8 });
await server.start();
console.log(`READY postgres://postgres:postgres@127.0.0.1:${port}/postgres`);
const stop = async () => { await server.stop(); await db.close(); process.exit(0); };
process.on("SIGINT", stop); process.on("SIGTERM", stop);
