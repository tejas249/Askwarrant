import { createMemoryDb, type Db } from "../src/lib/db";
import { seedFromFixtures, type SeedResult } from "../src/lib/seed";

export async function seededDb(): Promise<{ db: Db; seed: SeedResult }> {
  const db = await createMemoryDb();
  return { db, seed: await seedFromFixtures(db) };
}
