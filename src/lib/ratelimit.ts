/**
 * Fixed-window counters, in memory. Good enough to stop a script hammering login or burning a
 * free-tier LLM quota; NOT shared across serverless instances or restarts. For a multi-instance
 * deployment, back `hit()` with Redis/Postgres (the interface is one function).
 */
interface Win { count: number; resetAt: number }
const buckets = new Map<string, Win>();

export interface Limit { max: number; windowMs: number }
export interface Verdict { ok: boolean; remaining: number; retryAfterSec: number }

export function hit(key: string, limit: Limit, now = Date.now()): Verdict {
  if (buckets.size > 10_000) for (const [k, w] of buckets) if (w.resetAt <= now) buckets.delete(k);
  let w = buckets.get(key);
  if (!w || w.resetAt <= now) { w = { count: 0, resetAt: now + limit.windowMs }; buckets.set(key, w); }
  w.count++;
  return { ok: w.count <= limit.max, remaining: Math.max(0, limit.max - w.count), retryAfterSec: Math.ceil((w.resetAt - now) / 1000) };
}

/** Peek without counting (used so only FAILED logins consume the budget). */
export function blocked(key: string, limit: Limit, now = Date.now()): Verdict {
  const w = buckets.get(key);
  if (!w || w.resetAt <= now) return { ok: true, remaining: limit.max, retryAfterSec: 0 };
  return { ok: w.count < limit.max, remaining: Math.max(0, limit.max - w.count), retryAfterSec: Math.ceil((w.resetAt - now) / 1000) };
}

export const clear = (key: string) => buckets.delete(key);
export const resetAll = () => buckets.clear();

export const LIMITS = {
  loginFailures: { max: 5, windowMs: 15 * 60_000 },   // per email+ip
  emailPerIp: { max: 10, windowMs: 60 * 60_000 },     // sign-up and reset emails
  linkPerIp: { max: 20, windowMs: 15 * 60_000 },       // using such a link
  askPerUser: { max: Number(process.env.ASK_PER_MIN ?? 20), windowMs: 60_000 },
  tryPerIp: { max: 20, windowMs: 10 * 60_000 },        // public demo
  uploadPerUser: { max: 100, windowMs: 60 * 60_000 },
  exportPerUser: { max: 10, windowMs: 60 * 60_000 },
} as const;

export const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";

export const tooMany = (v: Verdict, what: string) =>
  Response.json({ error: `Too many ${what}. Try again in ${v.retryAfterSec}s.` }, { status: 429, headers: { "retry-after": String(v.retryAfterSec) } });
