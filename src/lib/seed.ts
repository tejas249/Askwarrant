import fs from "node:fs";
import path from "node:path";
import type { Db } from "./db";
import { hashPassword, loadUser, type User } from "./auth";
import { ingestDocument } from "./ingest";

interface Manifest {
  org: string; password: string; groups: string[];
  users: { key: string; name: string; email: string; role: "admin" | "member"; groups: string[] }[];
  documents: { file: string; title: string; owner: string; groups: string[] }[];
}

export interface SeedResult { orgId: string; users: Record<string, User>; groups: Record<string, string>; docs: Record<string, string> }

/** Seeds the demo org from evals/fixtures. Used by `npm run db:seed`, tests and the eval runner. */
export async function seedFromFixtures(db: Db, dir = path.join(process.cwd(), "evals", "fixtures")): Promise<SeedResult> {
  const m: Manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const orgId = (await db.query<{ id: string }>("INSERT INTO orgs (name) VALUES ($1) RETURNING id", [m.org])).rows[0].id;
  const groups: Record<string, string> = {};
  for (const g of m.groups)
    groups[g] = (await db.query<{ id: string }>("INSERT INTO groups (org_id, name) VALUES ($1,$2) RETURNING id", [orgId, g])).rows[0].id;
  const pw = hashPassword(m.password);
  const users: Record<string, User> = {};
  for (const u of m.users) {
    const id = (await db.query<{ id: string }>(
      "INSERT INTO users (org_id,email,name,password_hash,role) VALUES ($1,$2,$3,$4,$5) RETURNING id", [orgId, u.email, u.name, pw, u.role])).rows[0].id;
    for (const g of u.groups) await db.query("INSERT INTO group_members (group_id, user_id) VALUES ($1,$2)", [groups[g], id]);
    users[u.key] = (await loadUser(db, id))!;
  }
  const docs: Record<string, string> = {};
  for (const d of m.documents) {
    const r = await ingestDocument(db, {
      orgId, actor: users[d.owner], title: d.title, type: "markdown",
      markdown: fs.readFileSync(path.join(dir, d.file), "utf8"), groupIds: d.groups.map((g) => groups[g]),
    });
    docs[d.title] = r.docId;
  }
  return { orgId, users, groups, docs };
}
