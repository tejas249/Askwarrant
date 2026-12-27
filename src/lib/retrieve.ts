import type { Db } from "./db";
import { vec } from "./db";
import { config } from "./config";
import { embedderFor, localEmbed } from "./embed";
import type { AiPolicy } from "./ai-policy";
import { contentTerms, stem, STOPWORDS, tokenize } from "./text";

export interface Hit {
  chunkId: string; docId: string; docTitle: string; docVersion: number;
  heading: string | null; content: string; ord: number;
  score: number;        // RRF score (or rerank score)
  similarity: number;   // cosine similarity to the query
  vecRank: number | null; lexRank: number | null;
}
export type Mode = "hybrid" | "vector" | "lexical";
export interface RetrieveOpts { orgId: string; userId: string; query: string; k?: number; mode?: Mode; rerank?: boolean; policy?: AiPolicy }

/**
 * The permission rule, as SQL. This is the only definition of "can read" in the codebase:
 * owner, or named in doc_acl directly, or via a group the user belongs to — and in the same org.
 */
export const READABLE_DOCS_SQL = `
  SELECT d.id FROM documents d
  WHERE d.org_id = $1 AND (
    d.owner_id = $2
    OR EXISTS (
      SELECT 1 FROM doc_acl a
      WHERE a.doc_id = d.id
        AND (a.user_id = $2 OR a.group_id IN (SELECT gm.group_id FROM group_members gm WHERE gm.user_id = $2))
    )
  )`;

export function lexicalQuery(q: string): string {
  const words = tokenize(q).filter((t) => !STOPWORDS.has(t)).map((t) => t.replace(/[^a-z0-9]/g, "")).filter((t) => t.length > 1);
  return [...new Set(words)].join(" | ");
}

/**
 * Entry point. With RETRIEVAL_SERVICE_URL set, retrieval runs in the Python service (same SQL, same
 * ranking); otherwise in-process. A service failure is surfaced, never silently routed around, so an
 * outage or version drift is visible instead of quietly changing behaviour.
 */
export async function retrieve(db: Db, o: RetrieveOpts): Promise<Hit[]> {
  return config.retrievalUrl ? retrieveRemote(o) : retrieveSql(db, o);
}

async function retrieveRemote(o: RetrieveOpts): Promise<Hit[]> {
  const res = await fetch(`${config.retrievalUrl}/retrieve`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-service-token": config.serviceToken },
    body: JSON.stringify({ org_id: o.orgId, user_id: o.userId, query: o.query, k: o.k, mode: o.mode, rerank: o.rerank, embedder: embedderFor(o.policy ?? "any").id }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`retrieval service ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return ((await res.json()) as { hits: Hit[] }).hits;
}

export async function retrieveSql(db: Db, o: RetrieveOpts): Promise<Hit[]> {
  const k = o.k ?? config.topK;
  const mode = o.mode ?? "hybrid";
  const pool = config.candidatePool;
  // Keyword-only search must not send the question to an embedding service.
  const embedder = embedderFor(o.policy ?? "any");
  // If the embedding service is down, keywords alone still find most things.
  const remoteVec = mode === "lexical" ? null : await embedder.embed([o.query]).catch((e) => {
    if (mode === "vector" || !lexicalQuery(o.query)) throw e;
    console.warn("[search] falling back to keywords:", e instanceof Error ? e.message : e);
    return null;
  });
  const qvec = vec(remoteVec?.[0] ?? localEmbed(o.query));
  const tsq = lexicalQuery(o.query);
  const wv = remoteVec ? 1 : 0;
  const wl = mode === "vector" || !tsq ? 0 : 1;
  const rrfK = config.rrfK;

  // Permission + org + freshness filtering happens in `cand`, BEFORE any ranking or LIMIT.
  // `c.doc_version = d.version` is belt-and-braces against stale chunks.
  const sql = `
    WITH readable AS (${READABLE_DOCS_SQL}),
    cand AS (
      SELECT c.id, c.embedding, c.embed_model, c.tsv, d.title AS t, c.ord AS o
      FROM chunks c
      JOIN readable r ON r.id = c.doc_id
      JOIN documents d ON d.id = c.doc_id AND c.doc_version = d.version
      WHERE c.org_id = $1
    ),
    vec AS (
      SELECT id, row_number() OVER (ORDER BY embedding <=> $3::vector, t, o) AS rnk
      FROM cand WHERE embed_model = $10 ORDER BY embedding <=> $3::vector, t, o LIMIT $4
    ),
    lex AS (
      SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, q) DESC, t, o) AS rnk
      FROM cand, to_tsquery('english', $5) q
      WHERE $6::float8 > 0 AND tsv @@ q
      ORDER BY ts_rank_cd(tsv, q) DESC, t, o LIMIT $4
    ),
    fused AS (
      SELECT id, SUM(w / ($7::float8 + rnk)) AS score, MAX(vr) AS vec_rank, MAX(lr) AS lex_rank
      FROM (
        SELECT id, $8::float8 AS w, rnk AS vr, NULL::bigint AS lr, rnk FROM vec
        UNION ALL
        SELECT id, $6::float8 AS w, NULL::bigint, rnk AS lr, rnk FROM lex
      ) u GROUP BY id HAVING SUM(w / ($7::float8 + rnk)) > 0
    )
    SELECT c.id AS chunk_id, c.doc_id, d.title, c.doc_version, c.heading, c.content, c.ord,
           f.score, CASE WHEN c.embed_model = $10 THEN 1 - (c.embedding <=> $3::vector) ELSE 0 END AS similarity, f.vec_rank, f.lex_rank
    FROM fused f JOIN chunks c ON c.id = f.id JOIN documents d ON d.id = c.doc_id
    ORDER BY f.score DESC, similarity DESC, d.title, c.ord
    LIMIT $9`;
  const poolSize = o.rerank ?? config.rerank ? Math.max(k * 3, pool) : k;
  const rows = (await db.query(sql, [o.orgId, o.userId, qvec, pool, tsq || "x", wl, rrfK, wv, poolSize, embedder.id])).rows;
  let hits: Hit[] = rows.map((r: any) => ({
    chunkId: r.chunk_id, docId: r.doc_id, docTitle: r.title, docVersion: r.doc_version,
    heading: r.heading, content: r.content, ord: r.ord,
    score: Number(r.score), similarity: Number(r.similarity),
    vecRank: r.vec_rank == null ? null : Number(r.vec_rank),
    lexRank: r.lex_rank == null ? null : Number(r.lex_rank),
  }));
  if (o.rerank ?? config.rerank) hits = rerank(o.query, hits);
  return hits.slice(0, k);
}

/**
 * Cheap reranker: blends the fused score with query-term coverage and phrase proximity in the chunk.
 * A cross-encoder (e.g. a hosted rerank API) is the upgrade path; this keeps the seam and runs offline.
 */
export function rerank(query: string, hits: Hit[]): Hit[] {
  const q = [...new Set(contentTerms(query))];
  if (!q.length) return hits;
  const max = Math.max(...hits.map((h) => h.score)) || 1;
  return hits
    .map((h) => {
      const terms = new Set(contentTerms((h.heading ?? "") + " " + h.content));
      const cov = q.filter((t) => terms.has(t) || terms.has(stem(t))).length / q.length;
      return { ...h, score: 0.5 * (h.score / max) + 0.5 * cov };
    })
    .sort((a, b) => b.score - a.score);
}

/** For tests/evals: ids of every doc a user can read. */
export async function readableDocIds(db: Db, orgId: string, userId: string): Promise<string[]> {
  return (await db.query<{ id: string }>(READABLE_DOCS_SQL, [orgId, userId])).rows.map((r) => r.id);
}
