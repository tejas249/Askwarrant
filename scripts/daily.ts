import "./env";
export {};
/** What /api/cron/daily does, for servers with their own scheduler: npm run daily */
const { getDb } = await import("../src/lib/db");
const { runDaily } = await import("../src/lib/daily");
const db = await getDb();
const report = await runDaily(db);
console.log(report);
await db.close();
if (Object.values(report).includes("failed")) process.exitCode = 1;
