"""Permission behaviour of the Python retrieval path (mirrors tests/permissions.test.ts)."""
import pytest

from app.retrieve import retrieve
from tests.conftest import add_document


def search(db, who, q, k=10, **kw):
    return retrieve(db.conn, org_id=db.org, user_id=db.uid(who), query=q, k=k, **kw)


def titles(hits):
    return {h["docTitle"] for h in hits}


def test_group_a_never_sees_group_b(db):
    hits = search(db, "bob", "salary band senior engineer bonus equity severance")
    assert "hr-compensation" not in titles(hits)
    assert "$142,000" not in " ".join(h["content"] for h in hits)


def test_owning_group_sees_it(db):
    assert search(db, "carol", "salary band for a senior engineer")[0]["docTitle"] == "hr-compensation"


def test_admin_has_no_implicit_access(db):
    assert "hr-compensation" not in titles(search(db, "alice", "salary band senior engineer"))


@pytest.mark.parametrize("who,forbidden", [
    ("bob", {"hr-compensation", "sales-playbook", "board-notes"}),
    ("dave", {"hr-compensation", "engineering-handbook", "ops-runbook", "board-notes"}),
    ("erin", {"hr-compensation", "engineering-handbook", "ops-runbook", "sales-playbook"}),
])
def test_never_returns_unreadable_docs_for_any_query(db, who, forbidden):
    for q in ["salary", "deploy freeze", "discount quota commission", "acquisition falcon revenue", "backups failover budget", "paid time off"]:
        assert not (titles(search(db, who, q, k=50)) & forbidden), (who, q)


def test_revocation_applies_to_next_query(db):
    c, dave = db.conn, db.uid("dave")
    assert "hr-compensation" not in titles(search(db, "dave", "severance"))
    c.execute("INSERT INTO group_members (group_id,user_id) VALUES (%s,%s)", (db.groups["HR"], dave))
    try:
        assert "hr-compensation" in titles(search(db, "dave", "severance"))
    finally:
        c.execute("DELETE FROM group_members WHERE group_id=%s AND user_id=%s", (db.groups["HR"], dave))
    assert "hr-compensation" not in titles(search(db, "dave", "severance"))


def test_private_doc_visible_only_to_owner(db):
    doc = add_document(db.conn, db.org, db.uid("dave"), "py-private", [("Notes", "The quokka migration is codenamed Mangrove.")])
    try:
        assert "py-private" in titles(search(db, "dave", "quokka migration codename"))
        for u in ["alice", "bob", "carol", "erin"]:
            assert "py-private" not in titles(search(db, u, "quokka migration codename"))
    finally:
        db.conn.execute("DELETE FROM documents WHERE id=%s", (doc,))


def test_other_org_gets_nothing_even_in_a_foreign_group(db):
    c = db.conn
    org2 = c.execute("INSERT INTO orgs (name) VALUES ('PyOther') RETURNING id").fetchone()["id"]
    uid = c.execute("INSERT INTO users (org_id,email,name,password_hash,role) VALUES (%s,'py@other.example','P','x','member') RETURNING id", (org2,)).fetchone()["id"]
    try:
        assert retrieve(c, org_id=str(org2), user_id=str(uid), query="paid time off salary", k=10) == []
        c.execute("INSERT INTO group_members (group_id,user_id) VALUES (%s,%s)", (db.groups["HR"], uid))
        assert retrieve(c, org_id=str(org2), user_id=str(uid), query="salary band", k=10) == []
    finally:
        c.execute("DELETE FROM orgs WHERE id=%s", (org2,))


def test_filter_never_starves_top_k(db):
    noisy = add_document(db.conn, db.org, db.uid("erin"), "py-kiwi-noise",
                         [(f"Kiwi {i}", f"Kiwi harvest schedule number {i} kiwi kiwi harvest.") for i in range(40)], [db.groups["Executives"]])
    pub = add_document(db.conn, db.org, db.uid("alice"), "py-kiwi-public",
                       [("Kiwi", "The cafeteria serves kiwi on Wednesdays."), ("Apple", "Apples on Mondays."), ("Pear", "Pears on Fridays."),
                        ("Plum", "Plums on Tuesdays."), ("Fig", "Figs on Thursdays.")], [db.groups["All Staff"]])
    try:
        hits = search(db, "bob", "kiwi harvest", k=5)
        assert len(hits) == 5 and "py-kiwi-noise" not in titles(hits)
    finally:
        db.conn.execute("DELETE FROM documents WHERE id = ANY(%s)", ([noisy, pub],))


def test_stale_version_chunk_is_ignored(db):
    doc = add_document(db.conn, db.org, db.uid("alice"), "py-versioned", [("Freeze", "The zephyr freeze starts Thursday.")], [db.groups["All Staff"]])
    try:
        db.conn.execute("UPDATE documents SET version = 2 WHERE id=%s", (doc,))  # chunks still say version 1
        assert "py-versioned" not in titles(search(db, "bob", "zephyr freeze starts"))
    finally:
        db.conn.execute("DELETE FROM documents WHERE id=%s", (doc,))


def test_modes_and_rerank(db):
    for mode in ("hybrid", "vector", "lexical"):
        hits = search(db, "carol", "annual bonus target for directors", k=3, mode=mode)
        assert hits and hits[0]["docTitle"] == "hr-compensation", mode
    assert search(db, "carol", "annual bonus target for directors", k=3, do_rerank=True)[0]["docTitle"] == "hr-compensation"


def test_invalid_mode_rejected(db):
    with pytest.raises(ValueError):
        search(db, "bob", "x", mode="nope")
