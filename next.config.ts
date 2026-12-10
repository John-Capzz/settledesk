import type { NextConfig } from "next";

const config: NextConfig = {
  // PGlite ships WASM and must not be bundled for the server.
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default config;
