import type { Db } from "./db";
import { syncAll } from "./connections";
import { purgeExpired } from "./privacy";
import { reindex } from "./reindex";
import { resumeUploads } from "./uploads";

/** Everything that should happen once a day, within a time budget. One job failing doesn't stop the rest. */
export async function runDaily(db: Db, budgetMs = Infinity): Promise<Record<string, unknown>> {
  const until = Date.now() + budgetMs, left = () => Math.max(0, until - Date.now());
  const jobs: [string, () => Promise<unknown>][] = [
    ["deletedQuestions", () => purgeExpired(db)],
    ["resumedUploads", () => resumeUploads(db)],
    ["reindex", () => reindex(db, { budgetMs: left() / 2 })],
    ["connections", () => syncAll(db, left() * 0.6)],
  ];
  const report: Record<string, unknown> = {};
  for (const [name, run] of jobs) {
    try { report[name] = await run(); } catch (e) { console.error(`[daily] ${name}`, e); report[name] = "failed"; }
  }
  return report;
}
