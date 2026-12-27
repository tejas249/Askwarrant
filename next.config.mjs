const dev = process.env.NODE_ENV === "development";

// Next injects inline scripts, so script-src allows them; a nonce would need proxy.ts on every
// request. The rest still limits an injected script or a hostile document: the page can only talk to
// this site, load images from it, and never be framed.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  `connect-src 'self'${dev ? " ws:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Loaded by name at run time to read scanned PDFs, so tracing can't see them.
const OCR = ["./node_modules/@tesseract.js-data/eng/4.0.0_best_int/*", "./node_modules/tesseract.js/src/**/*", "./node_modules/tesseract.js-core/*lstm.js", "./node_modules/tesseract.js-core/*lstm.wasm",
  "./node_modules/{wasm-feature-detect,regenerator-runtime,is-url,node-fetch,whatwg-url,tr46,webidl-conversions,bmp-js,zlibjs}/**/*", "./node_modules/@napi-rs/canvas*/**/*"];
const READS_FILES = ["/api/documents", "/api/uploads/[id]", "/api/v1/documents", "/api/connections/[id]/sync", "/api/cron/daily"];

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Native/WASM deps must not be bundled into route handlers.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector","pg", "unpdf", "mammoth", "turndown", "tesseract.js", "@napi-rs/canvas"],
  // Read from disk at run time to set up the public demo.
  outputFileTracingIncludes: { "/try": ["./evals/fixtures/*.md"], "/api/try": ["./evals/fixtures/*.md"], ...Object.fromEntries(READS_FILES.map((r) => [r, OCR])) },
  poweredByHeader: false,
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: csp },
        { key: "Strict-Transport-Security", value: "max-age=31536000" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ],
    }];
  },
};
export default nextConfig;
