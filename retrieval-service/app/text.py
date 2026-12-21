"""Tokenisation shared by the embedder, lexical query builder and reranker.

Must stay byte-for-byte compatible with src/lib/text.ts: the parity test in
tests/test_embed_parity.py checks it against vectors produced by the TypeScript implementation.
"""
from __future__ import annotations

import re
from typing import List

STOPWORDS = set(
    """a an the and or but if then else of to in on at by for with from into over under about as is are was were be been being
  do does did done doing have has had having it its this that these those there here i you he she we they me my your our their
  what which who whom whose when where why how can could should would may might will shall must not no nor so than too very
  just also any all each some such only own same other more most much many long often get got us them him her""".split()
)

_TOKEN = re.compile(r"[a-z0-9][a-z0-9.,%$'-]*[a-z0-9%]|[a-z0-9]")


def stem(w: str) -> str:
    if len(w) > 5 and w.endswith("ing"):
        return w[:-3]
    if len(w) > 4 and w.endswith("ed"):
        return w[:-2]
    if len(w) > 4 and w.endswith("es"):
        return w[:-2]
    if len(w) > 3 and w.endswith("s") and not w.endswith("ss"):
        return w[:-1]
    return w


def tokenize(text: str) -> List[str]:
    out = []
    for t in _TOKEN.findall(text.lower()):
        t = re.sub(r"[.,'-]+$", "", t)
        t = re.sub(r"'s$", "", t)
        if t:
            out.append(t)
    return out


def content_terms(text: str) -> List[str]:
    return [stem(t) for t in tokenize(text) if t not in STOPWORDS]
