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

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Native/WASM deps must not be bundled into route handlers.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector","pg", "unpdf"],
  // Read from disk at run time to set up the public demo.
  outputFileTracingIncludes: { "/try": ["./evals/fixtures/*.md"], "/api/try": ["./evals/fixtures/*.md"] },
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
