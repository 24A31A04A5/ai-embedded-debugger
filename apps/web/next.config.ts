import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't prerender error pages - they need to be rendered dynamically during errors
  trailingSlash: false,
  // Enable standalone output when building container images (avoids Windows pnpm symlink EPERM locally)
  output:
    process.env.NEXT_OUTPUT_STANDALONE === "true"
      ? "standalone"
      : undefined,
  // Trace from the monorepo root so pnpm-hoisted deps (e.g. next/dist/compiled/*) ship in the Vercel function
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
};

export default nextConfig;