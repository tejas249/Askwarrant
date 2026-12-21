"""Query embedding. Port of src/lib/embed.ts (local feature-hashing + OpenAI-compatible)."""
from __future__ import annotations

import math
import os
from typing import Dict, List

import httpx

from .text import content_terms

EMBED_DIM = 384
_MASK = 0xFFFFFFFF


def _fnv(s: str, seed: int = 2166136261) -> int:
    h = seed & _MASK
    for ch in s:
        h ^= ord(ch)
        h = (h * 16777619) & _MASK
    return h


def local_embed(text: str) -> List[float]:
    terms = content_terms(text)
    counts: Dict[str, float] = {}
    for i, t in enumerate(terms):
        counts[t] = counts.get(t, 0.0) + 1
        if i + 1 < len(terms):
            bg = t + "_" + terms[i + 1]
            counts[bg] = counts.get(bg, 0.0) + 0.5
    v = [0.0] * EMBED_DIM
    for t, c in counts.items():
        h = _fnv(t)
        sign = 1 if _fnv(t, 0x9E3779B1) & 1 else -1
        v[h % EMBED_DIM] += sign * (1 + math.log(c))
    norm = math.sqrt(sum(x * x for x in v)) or 1.0
    return [float(f"{x / norm:.6f}") + 0.0 for x in v]


def _openai_embed(texts: List[str]) -> List[List[float]]:
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise RuntimeError("EMBED_PROVIDER=openai requires OPENAI_API_KEY")
    base = os.environ.get("EMBED_BASE_URL", "https://api.openai.com/v1")
    r = httpx.post(
        f"{base}/embeddings",
        headers={"authorization": f"Bearer {key}"},
        json={"model": os.environ.get("EMBED_MODEL", "text-embedding-3-small"), "input": texts, "dimensions": EMBED_DIM},
        timeout=30,
    )
    r.raise_for_status()
    data = sorted(r.json()["data"], key=lambda d: d["index"])
    return [d["embedding"] for d in data]


def embed_one(text: str) -> List[float]:
    provider = os.environ.get("EMBED_PROVIDER") or ("openai" if os.environ.get("OPENAI_API_KEY") else "local")
    return _openai_embed([text])[0] if provider == "openai" else local_embed(text)
