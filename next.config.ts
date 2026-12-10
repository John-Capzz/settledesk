import type { NextConfig } from "next";

const config: NextConfig = {
  // Separate build output for the local-fork E2E build, so it never overwrites the normal build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // PGlite ships WASM and must not be bundled for the server.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default config;
