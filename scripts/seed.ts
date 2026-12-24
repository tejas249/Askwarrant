import "./env";
import { getDb } from "../src/lib/db";
import { DEMO_ORG_ID } from "../src/lib/demo";
import { seedFromFixtures } from "../src/lib/seed";

const db = await getDb();
const existing = (await db.query<{ n: number }>("SELECT count(*)::int n FROM orgs WHERE id<>$1", [DEMO_ORG_ID])).rows[0].n;
if (existing) {
  console.log("Database already has data; skipping seed. Delete .data/ (or truncate) to reseed.");
} else {
  const r = await seedFromFixtures(db);
  console.log(`Seeded org with ${Object.keys(r.users).length} users and ${Object.keys(r.docs).length} documents.`);
  console.log("Sign in as alice@acme.example (admin), bob@, carol@, dave@, erin@acme.example — password: demo1234");
}
await db.close();
