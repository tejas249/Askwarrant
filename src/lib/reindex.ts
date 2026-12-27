import type { Db } from "./db";
import { vec } from "./db";
import type { AiPolicy } from "./ai-policy";
import { embeddingText } from "./chunk";
import { embedderFor } from "./embed";

/**
 * Re-embeds passages made by a different embedder than their workspace now uses: after EMBED_PROVIDER or
 * EMBED_MODEL changes, or a workspace changes its AI setting. Safe to stop and run again.
 */
export async function reindex(db: Db, o: { orgId?: string; budgetMs?: number } = {}): Promise<{ done: number; left: number }> {
  const until = Date.now() + (o.budgetMs ?? Infinity);
  let done = 0, left = 0;
  const orgs = (await db.query<{ id: string; ai_policy: AiPolicy }>("SELECT id, ai_policy FROM orgs WHERE $1::uuid IS NULL OR id=$1 ORDER BY created_at", [o.orgId ?? null])).rows;
  for (const org of orgs) {
    const to = embedderFor(org.ai_policy);
    while (Date.now() < until) {
      const rows = (await db.query<{ id: string; heading: string | null; content: string }>(
        "SELECT id, heading, content FROM chunks WHERE org_id=$1 AND embed_model <> $2 ORDER BY id LIMIT 96", [org.id, to.id])).rows;
      if (!rows.length) break;
      const vectors = await to.embed(rows.map((r) => embeddingText({ ord: 0, heading: r.heading, content: r.content })));
      await db.query(
        `UPDATE chunks c SET embedding=x.v::vector, embed_model=$1 FROM unnest($2::uuid[], $3::text[]) AS x(id, v) WHERE c.id=x.id`,
        [to.id, rows.map((r) => r.id), vectors.map(vec)]);
      done += rows.length;
    }
    left += (await db.query<{ n: number }>("SELECT count(*)::int n FROM chunks WHERE org_id=$1 AND embed_model <> $2", [org.id, to.id])).rows[0].n;
  }
  return { done, left };
}
