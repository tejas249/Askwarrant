#!/usr/bin/env bash
# Starts the seeded Postgres+pgvector wire server (from the repo root), runs pytest against it, stops it.
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${PG_PORT:-54329}"
PG_PORT=$PORT npx tsx scripts/pg-server.ts > /tmp/aw-pg-server.log 2>&1 &
PID=$!
trap 'kill $PID 2>/dev/null || true' EXIT
for i in $(seq 1 60); do grep -q READY /tmp/aw-pg-server.log 2>/dev/null && break; sleep 0.5; done
grep -q READY /tmp/aw-pg-server.log || { cat /tmp/aw-pg-server.log; exit 1; }
cd retrieval-service
TEST_DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:$PORT/postgres" ${PYTHON:-.venv/bin/python} -m pytest "$@"
