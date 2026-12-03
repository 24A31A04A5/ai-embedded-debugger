import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't prerender error pages - they need to be rendered dynamically during errors
  trailingSlash: false,
  // Fix workspace root detection warning for monorepo
  outputFileTracingRoot: __dirname,
};

export default nextConfig;