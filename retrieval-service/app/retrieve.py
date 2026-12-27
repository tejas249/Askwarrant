"""Permission-aware hybrid retrieval. Port of src/lib/retrieve.ts.

READABLE_DOCS_SQL is the single definition of "can read" in this service. It runs inside the same
statement as ranking, BEFORE any ORDER BY ... LIMIT, so forbidden rows can never take a top-k slot.
"""
from __future__ import annotations

import os
import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional

from .embed import embed_one, embedder_id, local_embed
from .text import STOPWORDS, content_terms, stem, tokenize

READABLE_DOCS_SQL = """
  SELECT d.id FROM documents d
  WHERE d.org_id = %(org)s AND (
    d.owner_id = %(user)s
    OR EXISTS (
      SELECT 1 FROM doc_acl a
      WHERE a.doc_id = d.id
        AND (a.user_id = %(user)s OR a.group_id IN (SELECT gm.group_id FROM group_members gm WHERE gm.user_id = %(user)s))
    )
  )"""

SEARCH_SQL = f"""
WITH readable AS ({READABLE_DOCS_SQL}),
cand AS (
  SELECT c.id, c.embedding, c.embed_model, c.tsv, d.title AS t, c.ord AS o
  FROM chunks c
  JOIN readable r ON r.id = c.doc_id
  JOIN documents d ON d.id = c.doc_id AND c.doc_version = d.version
  WHERE c.org_id = %(org)s
),
vec AS (
  SELECT id, row_number() OVER (ORDER BY embedding <=> %(qvec)s::vector, t, o) AS rnk
  FROM cand WHERE embed_model = %(embedder)s ORDER BY embedding <=> %(qvec)s::vector, t, o LIMIT %(pool)s
),
lex AS (
  SELECT id, row_number() OVER (ORDER BY ts_rank_cd(tsv, q) DESC, t, o) AS rnk
  FROM cand, to_tsquery('english', %(tsq)s) q
  WHERE %(wl)s::float8 > 0 AND tsv @@ q
  ORDER BY ts_rank_cd(tsv, q) DESC, t, o LIMIT %(pool)s
),
fused AS (
  SELECT id, SUM(w / (%(rrfk)s::float8 + rnk)) AS score, MAX(vr) AS vec_rank, MAX(lr) AS lex_rank
  FROM (
    SELECT id, %(wv)s::float8 AS w, rnk AS vr, NULL::bigint AS lr, rnk FROM vec
    UNION ALL
    SELECT id, %(wl)s::float8 AS w, NULL::bigint, rnk AS lr, rnk FROM lex
  ) u GROUP BY id HAVING SUM(w / (%(rrfk)s::float8 + rnk)) > 0
)
SELECT c.id AS chunk_id, c.doc_id, d.title, c.doc_version, c.heading, c.content, c.ord,
       f.score, CASE WHEN c.embed_model = %(embedder)s THEN 1 - (c.embedding <=> %(qvec)s::vector) ELSE 0 END AS similarity, f.vec_rank, f.lex_rank
FROM fused f JOIN chunks c ON c.id = f.id JOIN documents d ON d.id = c.doc_id
ORDER BY f.score DESC, similarity DESC, d.title, c.ord
LIMIT %(limit)s"""

MODES = ("hybrid", "vector", "lexical")


def lexical_query(q: str) -> str:
    words = [re.sub(r"[^a-z0-9]", "", t) for t in tokenize(q) if t not in STOPWORDS]
    seen: List[str] = []
    for w in words:
        if len(w) > 1 and w not in seen:
            seen.append(w)
    return " | ".join(seen)


@dataclass
class Settings:
    top_k: int = 6
    pool: int = 30
    rrf_k: int = 60
    rerank: bool = False

    @staticmethod
    def from_env() -> "Settings":
        return Settings(rerank=os.environ.get("RERANK") == "1")


def rerank(query: str, hits: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    q = list(dict.fromkeys(content_terms(query)))
    if not q or not hits:
        return hits
    mx = max(h["score"] for h in hits) or 1.0
    out = []
    for h in hits:
        terms = set(content_terms((h["heading"] or "") + " " + h["content"]))
        cov = sum(1 for t in q if t in terms or stem(t) in terms) / len(q)
        out.append({**h, "score": 0.5 * (h["score"] / mx) + 0.5 * cov})
    return sorted(out, key=lambda h: -h["score"])


def retrieve(conn, *, org_id: str, user_id: str, query: str, k: Optional[int] = None,
             mode: str = "hybrid", do_rerank: Optional[bool] = None, settings: Optional[Settings] = None, embedder: Optional[str] = None) -> List[Dict[str, Any]]:
    s = settings or Settings.from_env()
    k = k or s.top_k
    if mode not in MODES:
        raise ValueError(f"mode must be one of {MODES}")
    use_rerank = s.rerank if do_rerank is None else do_rerank
    embedder = embedder or embedder_id()
    tsq = lexical_query(query)
    params = {
        "org": org_id, "user": user_id,
        "qvec": "[" + ",".join(repr(x) for x in (local_embed(query) if mode == "lexical" else embed_one(query, embedder))) + "]",  # keyword-only search stays offline
        "embedder": embedder, "pool": s.pool, "tsq": tsq or "x", "rrfk": s.rrf_k,
        "wv": 0.0 if mode == "lexical" else 1.0,
        "wl": 0.0 if (mode == "vector" or not tsq) else 1.0,
        "limit": max(k * 3, s.pool) if use_rerank else k,
    }
    with conn.cursor() as cur:
        cur.execute(SEARCH_SQL, params)
        rows = cur.fetchall()
    hits = [{
        "chunkId": str(r["chunk_id"]), "docId": str(r["doc_id"]), "docTitle": r["title"], "docVersion": r["doc_version"],
        "heading": r["heading"], "content": r["content"], "ord": r["ord"],
        "score": float(r["score"]), "similarity": float(r["similarity"]),
        "vecRank": None if r["vec_rank"] is None else int(r["vec_rank"]),
        "lexRank": None if r["lex_rank"] is None else int(r["lex_rank"]),
    } for r in rows]
    if use_rerank:
        hits = rerank(query, hits)
    return hits[:k]
