import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't prerender error pages - they need to be rendered dynamically during errors
  trailingSlash: false,
  // Output standalone for container deployment and to ensure App Router mode
  output: "standalone",
  // Fix workspace root detection warning for monorepo
  outputFileTracingRoot: __dirname,
};

export default nextConfig;