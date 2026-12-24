import fs from "node:fs";
import path from "node:path";
import type { Db } from "./db";
import { loadUser, type User } from "./auth";
import { ingestDocument } from "./ingest";
import { isUniqueViolation } from "./team";
import { DEMO_DOCS, DEMO_PEOPLE, EVERYONE, type DemoPerson } from "@/content/demo";

/**
 * The workspace behind the public "try it" page. It's an ordinary workspace, so visitors get the real
 * search, access rules and answers, but nobody can sign in to it: its people have no password, and
 * their addresses are unverified and end in .invalid, which no mail or sign-in provider can own.
 */
export const DEMO_ORG_ID = "00000000-0000-4000-8000-00000000de30";
const USER_IDS: Record<DemoPerson, string> = {
  bob: "00000000-0000-4000-8000-00000000de31",
  carol: "00000000-0000-4000-8000-00000000de32",
  dave: "00000000-0000-4000-8000-00000000de33",
};

export const demoText = (file: string) => fs.readFileSync(path.join(process.cwd(), "evals", "fixtures", file), "utf8");

async function setUp(db: Db): Promise<void> {
  // Visitors' questions only go to services that don't train on them.
  await db.query("INSERT INTO orgs (id, name, ai_policy) VALUES ($1,'Acme (public demo)','no_training') ON CONFLICT DO NOTHING", [DEMO_ORG_ID]);
  for (const g of [EVERYONE, ...DEMO_PEOPLE.map((p) => p.team)])
    await db.query("INSERT INTO groups (org_id, name) VALUES ($1,$2) ON CONFLICT DO NOTHING", [DEMO_ORG_ID, g]);
  for (const p of DEMO_PEOPLE) {
    await db.query("INSERT INTO users (id, org_id, email, name, role, email_verified) VALUES ($1,$2,$3,$4,'member',false) ON CONFLICT DO NOTHING",
      [USER_IDS[p.key], DEMO_ORG_ID, `${p.key}@demo.invalid`, p.name]);
    await db.query("INSERT INTO group_members (group_id, user_id) SELECT id, $2 FROM groups WHERE org_id=$1 AND name = ANY($3::text[]) ON CONFLICT DO NOTHING",
      [DEMO_ORG_ID, USER_IDS[p.key], [EVERYONE, p.team]]);
  }
  const groups = (await db.query<{ id: string; name: string }>("SELECT id, name FROM groups WHERE org_id=$1", [DEMO_ORG_ID])).rows;
  for (const d of DEMO_DOCS) {
    const input = {
      orgId: DEMO_ORG_ID, actor: { id: USER_IDS[d.owner], role: "member" as const }, title: d.title, type: "markdown" as const,
      markdown: demoText(d.file), groupIds: groups.filter((g) => g.name === d.group).map((g) => g.id),
    };
    // Unchanged documents are skipped. Two servers starting at once can both try to add one; the other's copy is the same.
    try { await ingestDocument(db, input); } catch (e) { if (!isUniqueViolation(e)) throw e; }
  }
}

const ready = new WeakMap<Db, Promise<void>>();
/** The sample person to answer as. Creates the workspace the first time it's needed. */
export async function demoUser(db: Db, person: DemoPerson): Promise<User> {
  if (!ready.has(db)) ready.set(db, setUp(db).catch((e) => { ready.delete(db); throw e; }));
  await ready.get(db);
  const u = await loadUser(db, USER_IDS[person]);
  if (!u) throw new Error("demo workspace is missing its people");
  return u;
}

/** Answers a day, across all visitors and servers, that may use an outside AI service. */
export const demoDailyLimit = () => Number(process.env.DEMO_ASKS_PER_DAY ?? 200);

/** Counts a question. false once today's limit is used up; the built-in answerer takes over then. */
export async function withinDemoBudget(db: Db, limit = demoDailyLimit()): Promise<boolean> {
  const { n } = (await db.query<{ n: number }>(
    `INSERT INTO demo_usage (day, n) VALUES ((now() AT TIME ZONE 'utc')::date, 1)
     ON CONFLICT (day) DO UPDATE SET n = demo_usage.n + 1 RETURNING n`)).rows[0];
  return n <= limit;
}
