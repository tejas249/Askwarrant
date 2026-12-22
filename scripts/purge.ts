import "./env";
export {};
/** Deletes question history past each workspace's limit. Schedule it daily: npm run purge */
const { getDb } = await import("../src/lib/db");
const { purgeExpired } = await import("../src/lib/privacy");
const db = await getDb();
console.log(`deleted ${await purgeExpired(db)} expired questions`);
await db.close();
