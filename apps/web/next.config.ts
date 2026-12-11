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
  // Fix workspace root detection warning for monorepo
  outputFileTracingRoot: __dirname,
  turbopack: {
    root: path.resolve(__dirname, "../.."),
  },
};

export default nextConfig;