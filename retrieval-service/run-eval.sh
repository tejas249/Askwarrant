#!/usr/bin/env bash
# Runs the full golden-set eval with every retrieval served by the FastAPI service.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PG_PORT:-54329}"; API="${API_PORT:-8099}"
export SERVICE_TOKEN=eval-token PG_PORT=$PORT
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$PORT/postgres" retrieval-service/.venv/bin/python -m uvicorn app.main:create_app --factory \
  --app-dir retrieval-service --port "$API" --log-level warning &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
RETRIEVAL_SERVICE_URL="http://127.0.0.1:$API" npx tsx scripts/eval.ts "$@"
