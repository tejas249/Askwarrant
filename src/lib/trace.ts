import crypto from "node:crypto";
import { isLocalUrl, type AiPolicy } from "./ai-policy";

/**
 * Minimal Langfuse client over the public ingestion API (no SDK, so it works on any runtime).
 * With no keys set it still mints a trace id, so every message row has one to join on later.
 */
const enabled = () => !!(process.env.LANGFUSE_PUBLIC_KEY && process.env.LANGFUSE_SECRET_KEY);
const host = () => (process.env.LANGFUSE_HOST || "https://cloud.langfuse.com").replace(/\/$/, "");

/**
 * Traces carry questions, passages and answers, so a workspace that limits who sees its text is only
 * traced to a Langfuse running on our own servers.
 */
export const tracingTo = (policy: AiPolicy): { host: string; local: boolean } | null => {
  if (!enabled()) return null;
  const local = isLocalUrl(host());
  return policy === "any" || local ? { host: host(), local } : null;
};

type Ev = { id: string; type: string; timestamp: string; body: Record<string, unknown> };

export class Trace {
  readonly id = crypto.randomUUID();
  private events: Ev[] = [];
  private t0 = Date.now();
  constructor(private name: string, private meta: { userId?: string; input?: unknown; policy?: AiPolicy } = {}) {}

  private push(type: string, body: Record<string, unknown>) {
    this.events.push({ id: crypto.randomUUID(), type, timestamp: new Date().toISOString(), body });
  }

  async span<T>(name: string, fn: () => Promise<T>, input?: unknown): Promise<T> {
    const start = new Date();
    try {
      const out = await fn();
      this.push("span-create", { traceId: this.id, name, startTime: start.toISOString(), endTime: new Date().toISOString(), input,
        output: summarize(out) });
      return out;
    } catch (e) {
      this.push("span-create", { traceId: this.id, name, startTime: start.toISOString(), endTime: new Date().toISOString(), input,
        level: "ERROR", statusMessage: String(e) });
      throw e;
    }
  }

  generation(g: { name: string; model: string; input: unknown; output: string; inputTokens: number; outputTokens: number; costUsd: number; startTime: Date }) {
    this.push("generation-create", {
      traceId: this.id, name: g.name, model: g.model, input: g.input, output: g.output,
      startTime: g.startTime.toISOString(), endTime: new Date().toISOString(),
      usage: { input: g.inputTokens, output: g.outputTokens, unit: "TOKENS", totalCost: g.costUsd },
    });
  }

  /** Flush with a short timeout; tracing must never break or noticeably slow a request. */
  async end(output: unknown, extra: Record<string, unknown> = {}) {
    this.events.unshift({
      id: crypto.randomUUID(), type: "trace-create", timestamp: new Date().toISOString(),
      body: { id: this.id, name: this.name, userId: this.meta.userId, input: this.meta.input, output, metadata: { latencyMs: Date.now() - this.t0, ...extra } },
    });
    if (!tracingTo(this.meta.policy ?? "any")) return;
    try {
      const auth = Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");
      await fetch(`${host()}/api/public/ingestion`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Basic ${auth}` },
        body: JSON.stringify({ batch: this.events }),
        signal: AbortSignal.timeout(2500),
      });
    } catch { /* swallow */ }
  }
}

function summarize(v: unknown) {
  if (Array.isArray(v)) return { count: v.length };
  if (typeof v === "string") return v.slice(0, 500);
  return undefined;
}

/** Link user feedback to the trace as a Langfuse score (best effort). */
export async function scoreTrace(traceId: string, value: number, comment?: string, policy: AiPolicy = "any") {
  if (!tracingTo(policy)) return;
  try {
    const auth = Buffer.from(`${process.env.LANGFUSE_PUBLIC_KEY}:${process.env.LANGFUSE_SECRET_KEY}`).toString("base64");
    await fetch(`${host()}/api/public/ingestion`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Basic ${auth}` },
      body: JSON.stringify({ batch: [{ id: crypto.randomUUID(), type: "score-create", timestamp: new Date().toISOString(),
        body: { traceId, name: "user-feedback", value, comment } }] }),
      signal: AbortSignal.timeout(2500),
    });
  } catch { /* swallow */ }
}
