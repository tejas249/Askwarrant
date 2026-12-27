"""Askwarrant retrieval service.

The caller (the Next.js app) authenticates the end user and passes org_id/user_id; this service
trusts them only because the shared SERVICE_TOKEN proves the caller is our app. It never accepts
a document-id filter from the caller: what a user can read is decided here, in SQL.
"""
from __future__ import annotations

import hmac
import os
import time
from contextlib import asynccontextmanager
from typing import List, Optional
from uuid import UUID

from fastapi import Depends, FastAPI, Header, HTTPException
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import BaseModel, Field

from .retrieve import MODES, retrieve


class RetrieveRequest(BaseModel):
    org_id: UUID
    user_id: UUID
    query: str = Field(min_length=1, max_length=2000)
    k: Optional[int] = Field(default=None, ge=1, le=50)
    mode: str = "hybrid"
    rerank: Optional[bool] = None
    embedder: Optional[str] = Field(default=None, max_length=200)  # what the workspace's AI setting allows


class Hit(BaseModel):
    chunkId: str
    docId: str
    docTitle: str
    docVersion: int
    heading: Optional[str]
    content: str
    ord: int
    score: float
    similarity: float
    vecRank: Optional[int]
    lexRank: Optional[int]


class RetrieveResponse(BaseModel):
    hits: List[Hit]
    elapsed_ms: float


def require_token(x_service_token: Optional[str] = Header(default=None)) -> None:
    expected = os.environ.get("SERVICE_TOKEN")
    if not expected:
        # Fail closed: an unauthenticated retrieval endpoint is a permission bypass.
        if os.environ.get("ALLOW_NO_AUTH") == "1":
            return
        raise HTTPException(status_code=503, detail="SERVICE_TOKEN is not configured")
    if not x_service_token or not hmac.compare_digest(x_service_token, expected):
        raise HTTPException(status_code=401, detail="invalid service token")


def make_app(dsn: Optional[str] = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        url = dsn or os.environ["DATABASE_URL"]
        pool = ConnectionPool(url, min_size=1, max_size=int(os.environ.get("POOL_MAX", "8")),
                              # prepare_threshold=None: never auto-create named server-side prepared statements. They break behind
                              # PgBouncer (transaction mode) and serverless poolers, which hand one backend to many clients.
                              kwargs={"row_factory": dict_row, "autocommit": True, "prepare_threshold": None}, open=True)
        app.state.pool = pool
        try:
            yield
        finally:
            pool.close()

    app = FastAPI(title="Askwarrant retrieval", lifespan=lifespan)

    @app.get("/healthz")
    def healthz():
        with app.state.pool.connection() as conn:
            conn.execute("SELECT 1")
        return {"ok": True}

    @app.post("/retrieve", response_model=RetrieveResponse, dependencies=[Depends(require_token)])
    def do_retrieve(req: RetrieveRequest):
        if req.mode not in MODES:
            raise HTTPException(status_code=422, detail=f"mode must be one of {list(MODES)}")
        t0 = time.perf_counter()
        with app.state.pool.connection() as conn:
            hits = retrieve(conn, org_id=str(req.org_id), user_id=str(req.user_id), query=req.query,
                            k=req.k, mode=req.mode, do_rerank=req.rerank, embedder=req.embedder)
        return {"hits": hits, "elapsed_ms": round((time.perf_counter() - t0) * 1000, 2)}

    return app


def create_app() -> FastAPI:  # uvicorn --factory app.main:create_app
    return make_app()
