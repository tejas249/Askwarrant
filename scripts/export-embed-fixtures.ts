// Regenerates the cross-language parity fixture: the TypeScript embedder is the reference,
// the Python port must reproduce these vectors.   npm run export:embed-fixtures
import fs from "node:fs";
import { localEmbed } from "../src/lib/embed";
import { lexicalQuery } from "../src/lib/retrieve";

const texts = [
  "How many days of paid time off do full-time employees get?",
  "What is the CEO's favourite colour?",
  "Production deploys are frozen on Fridays after 14:00 UTC.",
  "Senior Engineer: $142,000 to $175,000.",
  "Where does EU customer data have to stay? eu-west-1 and us-east-1",
  "The API availability target is 99.95% per month; p95 latency under 300 ms.",
  "Sev1 incidents must be acknowledged within 5 minutes — ünïcode & punctuation!",
  "",
];
fs.mkdirSync("retrieval-service/tests/fixtures", { recursive: true });
fs.writeFileSync("retrieval-service/tests/fixtures/embed_vectors.json",
  JSON.stringify(texts.map((t) => ({ text: t, vector: localEmbed(t), lexical: lexicalQuery(t) })), null, 0));
console.log(`wrote ${texts.length} fixtures`);
