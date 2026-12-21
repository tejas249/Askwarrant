import os
import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row

from app.embed import local_embed
from app.main import make_app

DSN = os.environ.get("TEST_DATABASE_URL")
TOKEN = "test-service-token"


def pytest_collection_modifyitems(config, items):
    if DSN:
        return
    skip = pytest.mark.skip(reason="TEST_DATABASE_URL not set; run ./run-tests.sh to start a seeded Postgres")
    for item in items:
        if "db" in item.fixturenames or "client" in item.fixturenames:
            item.add_marker(skip)


@pytest.fixture(scope="session")
def conn():
    with psycopg.connect(DSN, row_factory=dict_row, autocommit=True, prepare_threshold=None) as c:
        yield c


@pytest.fixture(scope="session")
def db(conn):
    """Seeded demo org (same fixtures as the TypeScript evals) plus lookup helpers."""
    users = {r["email"].split("@")[0]: r for r in conn.execute("SELECT id, org_id, email FROM users").fetchall()}
    groups = {r["name"]: r["id"] for r in conn.execute("SELECT id, name FROM groups").fetchall()}
    docs = {r["title"]: r["id"] for r in conn.execute("SELECT id, title FROM documents").fetchall()}

    class DB:
        pass

    d = DB()
    d.conn, d.users, d.groups, d.docs = conn, users, groups, docs
    d.org = str(users["bob"]["org_id"])
    d.uid = lambda name: str(users[name]["id"])
    return d


@pytest.fixture(scope="session")
def client(db):
    os.environ["SERVICE_TOKEN"] = TOKEN
    with TestClient(make_app(DSN)) as c:
        c.headers.update({"x-service-token": TOKEN})
        yield c


def add_document(conn, org, owner, title, sections, group_ids=()):
    """Insert a doc with one chunk per (heading, content). Returns the doc id."""
    doc_id = conn.execute(
        "INSERT INTO documents (org_id, owner_id, title, source_type, version, content_hash) VALUES (%s,%s,%s,'markdown',1,%s) RETURNING id",
        (org, owner, title, uuid.uuid4().hex)).fetchone()["id"]
    for g in group_ids:
        conn.execute("INSERT INTO doc_acl (doc_id, group_id) VALUES (%s,%s)", (doc_id, g))
    for i, (heading, content) in enumerate(sections):
        vec = "[" + ",".join(repr(x) for x in local_embed(f"{heading}\n{content}")) + "]"
        conn.execute(
            "INSERT INTO chunks (org_id, doc_id, doc_version, ord, heading, content, embedding) VALUES (%s,%s,1,%s,%s,%s,%s::vector)",
            (org, doc_id, i, heading, content, vec))
    return doc_id
