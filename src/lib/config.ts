// Central, typed access to environment configuration.
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  get databaseUrl() { return process.env.DATABASE_URL || ""; },
  get pgliteDir() { return process.env.PGLITE_DIR || ".data/pglite"; },
  get authSecret() { return process.env.AUTH_SECRET || "dev-only-secret-change-me"; },
  /** anthropic | mock | chain | groq | gemini | openrouter | cerebras | ollama. Auto: any free key => chain. */
  get llmProvider(): string {
    if (process.env.LLM_PROVIDER) return process.env.LLM_PROVIDER;
    if (process.env.LLM_CHAIN) return "chain";
    const keys = ["GROQ_API_KEY", "GEMINI_API_KEY", "OPENROUTER_API_KEY", "CEREBRAS_API_KEY"];
    if (keys.some((k) => process.env[k])) return "chain";
    return process.env.ANTHROPIC_API_KEY ? "anthropic" : "mock";
  },
  get answerModel() { return process.env.ANSWER_MODEL || "claude-sonnet-5-5"; },
  get priceIn() { return num(process.env.PRICE_IN_PER_MTOK, 3); },
  get priceOut() { return num(process.env.PRICE_OUT_PER_MTOK, 15); },
  get embedProvider() { return (process.env.EMBED_PROVIDER || (process.env.OPENAI_API_KEY ? "openai" : "local")) as "local" | "openai"; },
  get embedModel() { return process.env.EMBED_MODEL || "text-embedding-3-small"; },
  get embedBaseUrl() { return process.env.EMBED_BASE_URL || "https://api.openai.com/v1"; },
  get rerank() { return process.env.RERANK === "1"; },
  // Chunking (tuned via `npm run eval`; see README "What failed").
  get chunkMaxChars() { return num(process.env.CHUNK_MAX_CHARS, 900); },
  get chunkOverlapChars() { return num(process.env.CHUNK_OVERLAP_CHARS, 120); },
  /** When set, retrieval is delegated to the FastAPI service (retrieval-service/). */
  get retrievalUrl() { return (process.env.RETRIEVAL_SERVICE_URL || "").replace(/\/$/, ""); },
  get serviceToken() { return process.env.SERVICE_TOKEN || ""; },
  topK: 6,
  candidatePool: 30,
  rrfK: 60,
};
export const EMBED_DIM = 384;
