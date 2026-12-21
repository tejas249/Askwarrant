import "./env";
import { getDb } from "../src/lib/db";
const db = await getDb();
console.log(`schema applied (${db.kind})`);
await db.close();
