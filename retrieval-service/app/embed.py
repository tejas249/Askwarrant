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


# (base url, model, key variable): keep in step with PRESETS in src/lib/embed.ts.
PRESETS = {
    "openai": ("https://api.openai.com/v1", "text-embedding-3-small", "OPENAI_API_KEY"),
    "gemini": ("https://generativelanguage.googleapis.com/v1beta/openai", "gemini-embedding-2", "GEMINI_API_KEY"),
}


def _provider() -> str:
    return os.environ.get("EMBED_PROVIDER") or ("openai" if os.environ.get("OPENAI_API_KEY") else "local")


def _model(provider: str) -> str:
    return os.environ.get("EMBED_MODEL") or PRESETS[provider][1]


def embedder_id() -> str:
    """What this service embeds with by default, as stored in chunks.embed_model."""
    p = _provider()
    return "local" if p == "local" else f"{p}:{_model(p)}"


def _remote_embed(provider: str, texts: List[str]) -> List[List[float]]:
    default_base, _, key_env = PRESETS[provider]
    key = os.environ.get(key_env)
    if not key:
        raise RuntimeError(f"EMBED_PROVIDER={provider} requires {key_env}")
    base = os.environ.get("EMBED_BASE_URL") or default_base
    r = httpx.post(
        f"{base}/embeddings",
        headers={"authorization": f"Bearer {key}"},
        json={"model": _model(provider), "input": texts, "dimensions": EMBED_DIM},
        timeout=30,
    )
    r.raise_for_status()
    data = r.json()["data"]
    return [d["embedding"] for _, d in sorted(enumerate(data), key=lambda x: x[1].get("index", x[0]))]


def embed_one(text: str, embedder: str) -> List[float]:
    if embedder == "local":
        return local_embed(text)
    if embedder != embedder_id():
        raise ValueError(f"this service embeds with {embedder_id()}, not {embedder}: give it the app's EMBED_* settings")
    return _remote_embed(_provider(), [text])[0]
