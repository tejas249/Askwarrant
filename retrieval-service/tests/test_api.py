import os

from fastapi.testclient import TestClient

from app.main import make_app
from tests.conftest import DSN, TOKEN


def body(db, who="bob", **kw):
    return {"org_id": db.org, "user_id": db.uid(who), "query": "How many days of paid time off do employees get?", **kw}


def test_health(client):
    assert client.get("/healthz").json() == {"ok": True}


def test_retrieve_returns_ranked_hits_in_ts_shape(client, db):
    r = client.post("/retrieve", json=body(db, k=3))
    assert r.status_code == 200
    j = r.json()
    assert len(j["hits"]) == 3 and j["elapsed_ms"] >= 0
    top = j["hits"][0]
    assert top["docTitle"] == "company-handbook" and "25 days" in top["content"]
    assert set(top) == {"chunkId", "docId", "docTitle", "docVersion", "heading", "content", "ord", "score", "similarity", "vecRank", "lexRank"}
    assert [h["score"] for h in j["hits"]] == sorted((h["score"] for h in j["hits"]), reverse=True)


def test_requires_service_token(db):
    os.environ["SERVICE_TOKEN"] = TOKEN
    with TestClient(make_app(DSN)) as c:
        assert c.post("/retrieve", json=body(db)).status_code == 401
        assert c.post("/retrieve", json=body(db), headers={"x-service-token": "wrong"}).status_code == 401


def test_fails_closed_when_token_not_configured(db, monkeypatch):
    monkeypatch.delenv("SERVICE_TOKEN", raising=False)
    monkeypatch.delenv("ALLOW_NO_AUTH", raising=False)
    with TestClient(make_app(DSN)) as c:
        assert c.post("/retrieve", json=body(db)).status_code == 503


def test_validation(client, db):
    assert client.post("/retrieve", json=body(db, k=0)).status_code == 422
    assert client.post("/retrieve", json=body(db, k=500)).status_code == 422
    assert client.post("/retrieve", json=body(db, mode="nope")).status_code == 422
    assert client.post("/retrieve", json={**body(db), "user_id": "not-a-uuid"}).status_code == 422
    assert client.post("/retrieve", json={**body(db), "query": ""}).status_code == 422


def test_api_cannot_be_used_to_read_another_users_documents(client, db):
    j = client.post("/retrieve", json=body(db, who="bob", query="salary band senior engineer", k=50)).json()
    assert all(h["docTitle"] != "hr-compensation" for h in j["hits"])
    # Caller-supplied extras (e.g. a doc filter) are ignored, not honoured.
    j = client.post("/retrieve", json={**body(db, who="bob", query="salary band"), "doc_ids": [str(db.docs["hr-compensation"])]}).json()
    assert all(h["docTitle"] != "hr-compensation" for h in j["hits"])


def test_repeated_concurrent_queries_do_not_hit_prepared_statement_collisions(client, db):
    # psycopg auto-prepares after 5 executions per connection. Several pooled connections sharing one
    # backend (PgBouncer transaction mode, serverless poolers, this test server) then collide on the name.
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=8) as ex:
        codes = list(ex.map(lambda _: client.post("/retrieve", json=body(db, k=2)).status_code, range(80)))
    assert set(codes) == {200}, {c: codes.count(c) for c in set(codes)}
