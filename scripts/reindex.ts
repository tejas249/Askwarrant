import "./env";
/** Re-embeds passages after EMBED_PROVIDER or EMBED_MODEL changes: npm run reindex */
const { getDb } = await import("../src/lib/db");
const { reindex } = await import("../src/lib/reindex");
const db = await getDb();
const r = await reindex(db);
console.log(`re-indexed ${r.done} passages, ${r.left} left`);
await db.close();
