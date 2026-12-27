import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Activity, BarChart3, CircleHelp, Clock, Coins, Gauge, ShieldAlert, ThumbsUp } from "@/components/icons";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getPrivacy } from "@/lib/privacy";
import { tracingTo } from "@/lib/trace";
import { complaints, unanswered } from "@/lib/review";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Admin" };

export default async function Admin() {
  const user = await requireUser();
  if (user.role !== "admin") notFound();
  const db = await getDb();
  const s = (await db.query(
    `SELECT count(*)::int AS requests,
            coalesce(avg(latency_ms),0)::int AS avg_latency,
            coalesce(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms),0)::int AS p95_latency,
            coalesce(sum(cost_usd),0) AS cost, coalesce(avg(cost_usd),0) AS avg_cost,
            count(*) FILTER (WHERE refused)::int AS refused,
            count(*) FILTER (WHERE verification IS NOT NULL AND NOT (verification->>'ok')::boolean)::int AS bad_citations
     FROM messages WHERE org_id=$1`, [user.orgId])).rows[0];
  const f = (await db.query(
    `SELECT count(*) FILTER (WHERE f.value=1)::int up, count(*) FILTER (WHERE f.value=-1)::int down
     FROM feedback f JOIN messages m ON m.id=f.message_id WHERE m.org_id=$1`, [user.orgId])).rows[0];
  const { reviewSince, aiPolicy } = await getPrivacy(db, user.orgId);
  // Decided in SQL, so a question an admin may not read never leaves the database.
  const recent = (await db.query(
    `SELECT m.id, CASE WHEN m.created_at >= $2::timestamptz THEN m.question END AS question,
            CASE WHEN m.created_at >= $2::timestamptz THEN u.name END AS name, m.refused, m.latency_ms, m.cost_usd, m.tokens_in, m.tokens_out, CASE WHEN m.created_at >= $2::timestamptz THEN m.trace_id END AS trace_id, m.created_at,
            (SELECT value FROM feedback WHERE message_id=m.id LIMIT 1) AS rating
     FROM messages m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY m.created_at DESC LIMIT 50`, [user.orgId, reviewSince])).rows;
  const [gaps, wrong] = reviewSince ? await Promise.all([unanswered(db, user), complaints(db, user)]) : [[], []];
  const host = tracingTo(aiPolicy)?.host;
  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow"><BarChart3 size={14} /> Insights</div>
          <h1>Admin</h1>
          <p className="sub">Usage, latency, cost and feedback for your organisation. <Link href="/admin/log" className="link">Activity log</Link></p>
        </div>
      </div>
      <div className="stats">
        {([[Activity, "Requests", s.requests], [Clock, "Avg latency", `${s.avg_latency} ms`], [Gauge, "p95 latency", `${s.p95_latency} ms`],
          [Coins, "Total cost", `$${Number(s.cost).toFixed(4)}`], [Coins, "Avg cost / req", `$${Number(s.avg_cost).toFixed(4)}`],
          [CircleHelp, "Refused (I don't know)", s.refused], [ShieldAlert, "Failed citation check", s.bad_citations], [ThumbsUp, "👍 / 👎", `${f.up} / ${f.down}`]] as const)
          .map(([Icon, k, v]) => <div className="card stat" key={k}><span className="k"><Icon size={14} /> {k}</span><b>{v}</b></div>)}
      </div>
      {gaps.length > 0 && <>
        <h2>Questions your documents couldn&apos;t answer</h2>
        <p className="mute small" style={{ margin: "-6px 0 12px" }}>Adding or sharing a document that covers these would help the most.</p>
        <div className="card table-card"><table className="stack">
          <thead><tr><th>Question</th><th>Asked</th><th>People</th><th>Last asked</th></tr></thead>
          <tbody>{gaps.map((g, i) => (
            <tr key={i}><td className="lead">{g.question}</td><td data-label="Asked" className="num">{g.times}</td><td data-label="People" className="num">{g.people}</td>
              <td data-label="Last asked" className="num mute">{new Date(g.last).toLocaleDateString("en", { dateStyle: "medium" })}</td></tr>))}</tbody>
        </table></div>
      </>}
      {wrong.length > 0 && <>
        <h2>Answers rated down</h2>
        <div className="card table-card"><table className="stack">
          <thead><tr><th>Question</th><th>What was wrong</th><th>Who</th><th>When</th></tr></thead>
          <tbody>{wrong.map((c) => (
            <tr key={c.id}><td className="lead"><details><summary>{c.question}</summary><p className="mute small answer-was">{c.answer}</p></details></td>
              <td data-label="What was wrong">{c.comment ?? <span className="mute">No comment</span>}</td><td data-label="Who">{c.who}</td>
              <td data-label="When" className="num mute">{new Date(c.at).toLocaleDateString("en", { dateStyle: "medium" })}</td></tr>))}</tbody>
        </table></div>
      </>}
      <h2>Recent requests</h2>
      <p className="mute small" style={{ margin: "-6px 0 12px" }}>
        {reviewSince
          ? `Question review is on. You can read questions asked since ${new Date(reviewSince).toLocaleString()}; everyone is told.`
          : "Questions, and who asked them, are hidden because question review is off."} <Link href="/settings" className="link">Privacy settings</Link>
      </p>
      <div className="card table-card">
        <table className="stack">
          <thead><tr><th>When</th>{reviewSince && <th>User</th>}<th>Question</th><th>ms</th><th>tokens</th><th>cost</th><th></th>{reviewSince && <th>trace</th>}</tr></thead>
          <tbody>
            {recent.map((m: any) => (
              <tr key={m.id}>
                <td data-label="When" className="num" style={{ whiteSpace: "nowrap", color: "var(--mute)" }}>{new Date(m.created_at).toLocaleString()}</td>{reviewSince && <td data-label="User" className={m.name ? "" : "empty"}>{m.name}</td>}
                <td className="lead">{m.question ? m.question.slice(0, 70) : <span className="mute">Hidden</span>}{m.refused && <span className="tag" style={{ marginLeft: 6, color: "var(--warn)" }}>IDK</span>}</td>
                <td data-label="ms" className="num">{m.latency_ms}</td><td data-label="Tokens" className="num">{m.tokens_in}/{m.tokens_out}</td><td data-label="Cost" className="num">${Number(m.cost_usd).toFixed(4)}</td>
                <td data-label="Rating" className={m.rating ? "" : "empty"}>{m.rating === 1 ? "👍" : m.rating === -1 ? "👎" : ""}</td>
                {reviewSince && <td data-label="Trace" className={m.trace_id ? "" : "empty"}>{!m.trace_id ? null : host ? <a href={`${host}/trace/${m.trace_id}`} target="_blank">{m.trace_id.slice(0, 8)}</a> : <code>{m.trace_id.slice(0, 8)}</code>}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
