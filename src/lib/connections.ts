import crypto from "node:crypto";
import type { Db } from "./db";
import { loadUser, type User } from "./auth";
import { audit } from "./audit";
import { config } from "./config";
import { ingestDocument } from "./ingest";
import { checkShareGroups } from "./sharing";
import { isUniqueViolation, TeamError } from "./team";
import { ConnectError } from "./connect/http";
import { checkNotion, notion } from "./connect/notion";
import { checkSlack, slack } from "./connect/slack";
import { drive } from "./connect/drive";
import type { Item, Provider, Source } from "./connect/types";

/** Documents imported from other apps. They belong to whoever connected the app, and follow the same access rules. */
export const APP: Record<Provider, string> = { notion: "Notion", slack: "Slack", drive: "Google Drive" };
const MAX_CONNECTIONS = 10;

const key = () => Buffer.from(crypto.hkdfSync("sha256", config.authSecret, "", "askwarrant connections", 32));
export function seal(secret: string): string {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(secret, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
export function unseal(sealed: string): string {
  try {
    const b = Buffer.from(sealed, "base64"), d = crypto.createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch { throw new ConnectError("This connection can't be opened any more. Disconnect it and connect again."); }
}

export interface Connection { id: string; provider: Provider; name: string; docs: number; syncedAt: string | null; syncing: boolean; problem: string | null; groupIds: string[] }
export async function listConnections(db: Db, user: User): Promise<Connection[]> {
  return (await db.query(
    `SELECT c.id, c.provider, c.name, c.synced_at, c.problem, c.group_ids, coalesce(c.syncing_until > now(), false) AS syncing,
            (SELECT count(*)::int FROM documents d WHERE d.connection_id=c.id) AS docs FROM connections c WHERE c.user_id=$1 ORDER BY c.created_at`, [user.id])).rows
    .map((r: any) => ({ id: r.id, provider: r.provider, name: r.name, docs: r.docs, syncedAt: r.synced_at ? new Date(r.synced_at).toISOString() : null, syncing: r.syncing, problem: r.problem, groupIds: r.group_ids }));
}

export async function addConnection(db: Db, user: User, c: { provider: Provider; secret: string; name: string; config?: object; groupIds: string[] }): Promise<string> {
  const groupIds = await checkShareGroups(db, user, c.groupIds);
  if ((await listConnections(db, user)).length >= MAX_CONNECTIONS) throw new TeamError(`You can connect up to ${MAX_CONNECTIONS} apps.`, 409);
  return db.tx(async (t) => {
    const id = (await t.query<{ id: string }>(
      "INSERT INTO connections (org_id, user_id, provider, name, secret_enc, config, group_ids) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::uuid[]) RETURNING id",
      [user.orgId, user.id, c.provider, c.name.slice(0, 100), seal(c.secret), JSON.stringify(c.config ?? {}), groupIds])).rows[0].id;
    await audit(t, user, "connection.added", APP[c.provider]);
    return id;
  });
}

/** Notion and Slack: the token is tried first, so a typo is caught straight away. */
export async function connectWithToken(db: Db, user: User, provider: "notion" | "slack", token: string, groupIds: string[]): Promise<string> {
  const secret = token.trim();
  if (!/^[\w-]{20,400}$/.test(secret)) throw new TeamError(`That doesn't look like a ${APP[provider]} token.`);
  let name: string;
  try { name = await (provider === "notion" ? checkNotion : checkSlack)(secret); }
  catch (e) { throw e instanceof ConnectError ? new TeamError(`${APP[provider]} didn't accept that token. Check you copied all of it.`) : e; }
  return addConnection(db, user, { provider, secret, name, groupIds });
}

export async function removeConnection(db: Db, user: User, id: string, documents: "keep" | "delete"): Promise<void> {
  await db.tx(async (t) => {
    const c = (await t.query<{ provider: Provider }>("SELECT provider FROM connections WHERE id=$1 AND user_id=$2 FOR UPDATE", [id, user.id])).rows[0];
    if (!c) throw new TeamError("Connection not found", 404);
    if (documents === "delete") await t.query("DELETE FROM documents WHERE connection_id=$1 AND owner_id=$2", [id, user.id]);
    await t.query("DELETE FROM connections WHERE id=$1", [id]);
    await audit(t, user, "connection.removed", APP[c.provider]);
  });
}

export interface SyncReport { added: number; updated: number; removed: number; failed: number; /** Out of time: call again to carry on. */ more: boolean; problem: string | null }
type Open = (c: { provider: Provider; secret: string; config: any }) => Source;
const open: Open = (c) => (c.provider === "notion" ? notion(c.secret) : c.provider === "slack" ? slack(c.secret) : drive(c.secret, c.config.folder));

/** Brings one connection up to date, within a time budget. null if it's missing or already being synced. */
export async function syncConnection(db: Db, id: string, budgetMs = Infinity, openSource: Open = open): Promise<SyncReport | null> {
  const c = (await db.query(
    "UPDATE connections SET syncing_until=now() + interval '3 minutes' WHERE id=$1 AND (syncing_until IS NULL OR syncing_until < now()) RETURNING *", [id])).rows[0];
  if (!c) return null;
  const until = Date.now() + budgetMs, r: SyncReport = { added: 0, updated: 0, removed: 0, failed: 0, more: false, problem: null };
  try {
    const user = await loadUser(db, c.user_id);
    if (!user) throw new ConnectError("This account is no longer active.");
    const source = openSource({ provider: c.provider, secret: unseal(c.secret_enc), config: c.config });
    const { items, complete } = await source.list();
    const have = new Map((await db.query<{ id: string; external_id: string; external_version: string }>(
      "SELECT id, external_id, external_version FROM documents WHERE connection_id=$1", [id])).rows.map((d) => [d.external_id, d]));
    // Groups they've since left (or that were deleted) are dropped, so new documents don't reach them.
    const groupIds = (await db.query<{ id: string }>(
      `SELECT g.id FROM groups g WHERE g.org_id=$1 AND g.id = ANY($3::uuid[]) AND ($4::boolean OR EXISTS (SELECT 1 FROM group_members m WHERE m.group_id=g.id AND m.user_id=$2))`,
      [user.orgId, user.id, c.group_ids, user.role === "admin"])).rows.map((g) => g.id);

    for (const item of items) {
      const cur = have.get(item.id);
      if (cur?.external_version === item.version) continue;
      if (Date.now() > until) { r.more = true; break; }
      await db.query("UPDATE connections SET syncing_until=now() + interval '3 minutes' WHERE id=$1", [id]);
      try {
        const content = await source.read(item);
        if (!content.markdown.trim()) continue;
        const status = await save(db, user, c, item, content, groupIds, cur?.id);
        if (status === "created") r.added++; else if (status === "updated") r.updated++;
      } catch (e) {
        // A plan limit or a refused connection will stop every other item too.
        if (e instanceof TeamError || (e instanceof ConnectError && /accepts|limiting|reach/.test(e.message))) throw e;
        r.failed++;
        if (!(e instanceof ConnectError)) console.error("[sync]", e instanceof Error ? e.message : e);
      }
    }
    if (complete && !r.more) {
      const listed = new Set(items.map((i) => i.id));
      for (const [ext, d] of have) if (!listed.has(ext) && (await source.gone(ext))) {
        await db.query("DELETE FROM documents WHERE id=$1 AND connection_id=$2", [d.id, id]); r.removed++;
      }
    }
    if (r.failed) r.problem = `${r.failed} ${r.failed === 1 ? "item" : "items"} couldn't be read.`;
    if (!complete) r.problem = [r.problem, `Only the first ${items.length} items are imported.`].filter(Boolean).join(" ");
  } catch (e) {
    if (!(e instanceof ConnectError || e instanceof TeamError)) console.error("[sync]", e);
    r.problem = e instanceof ConnectError || e instanceof TeamError ? e.message : "Something went wrong. Please try again later.";
  }
  await db.query("UPDATE connections SET syncing_until=NULL, problem=$2, synced_at=CASE WHEN $3::boolean THEN synced_at ELSE now() END WHERE id=$1", [id, r.problem, r.more]);
  return r;
}

async function save(db: Db, user: User, c: { id: string; provider: Provider }, item: Item, content: Awaited<ReturnType<Source["read"]>>, groupIds: string[], docId?: string) {
  const base = item.title.replace(/\s+/g, " ").trim().slice(0, 100) || "Untitled", app = APP[c.provider];
  const input = { orgId: user.orgId, actor: user, ...content, groupIds, keepSharing: true, external: { connectionId: c.id, id: item.id, version: item.version, url: item.url } };
  if (docId) return (await ingestDocument(db, { ...input, title: base, docId })).status;
  // Titles are unique in a workspace, and an import must never replace a document that happens to share one.
  for (let n = 0; ; n++) {
    const title = n === 0 ? base : n === 1 ? `${base} (${app})` : `${base} (${app} ${n})`;
    if ((await db.query("SELECT 1 FROM documents WHERE org_id=$1 AND title=$2", [user.orgId, title])).rows.length) continue;
    try { return (await ingestDocument(db, { ...input, title })).status; } catch (e) { if (!isUniqueViolation(e) || n > 50) throw e; }
  }
}

/** Every connection, longest-waiting first. For the daily job. */
export async function syncAll(db: Db, budgetMs = Infinity): Promise<{ synced: number; withProblems: number }> {
  const until = Date.now() + budgetMs, out = { synced: 0, withProblems: 0 };
  for (const { id } of (await db.query<{ id: string }>("SELECT id FROM connections ORDER BY synced_at NULLS FIRST")).rows) {
    if (Date.now() >= until) break;
    const r = await syncConnection(db, id, until - Date.now());
    if (r) { out.synced++; if (r.problem) out.withProblems++; }
  }
  return out;
}
