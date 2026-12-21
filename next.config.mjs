/** @type {import('next').NextConfig} */
const nextConfig = {
  // Native/WASM deps must not be bundled into route handlers.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector","pg", "unpdf"],
};
export default nextConfig;
