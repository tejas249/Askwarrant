# Retrieval service (FastAPI)

Permission-aware hybrid retrieval, moved out of the Next.js app. Same SQL and ranking as `src/lib/retrieve.ts`.

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
DATABASE_URL=postgresql://... SERVICE_TOKEN=secret .venv/bin/uvicorn app.main:create_app --factory --port 8000
# Next.js: RETRIEVAL_SERVICE_URL=http://localhost:8000 SERVICE_TOKEN=secret
```

`POST /retrieve {org_id, user_id, query, k?, mode?, rerank?}` -> `{hits, elapsed_ms}`. `GET /healthz`.

Trust model: the caller authenticates the end user and sends their ids; the shared `x-service-token` proves the caller is our app. The service fails closed (503) with no token configured and ignores any caller-supplied document filter.

Tests (`./run-tests.sh`) start a seeded Postgres+pgvector over the wire protocol (PGlite, no Docker), then run pytest: ACL, org isolation, no top-k starvation, stale versions, API auth/validation, and exact vector parity with the TypeScript embedder (`npm run export:embed-fixtures` regenerates the reference). `./run-eval.sh` runs the whole golden set with every retrieval served by this service.
