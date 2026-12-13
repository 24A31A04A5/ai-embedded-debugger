import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL(".", import.meta.url)),
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: [
      "app/**/*.test.tsx",
      "components/**/*.test.tsx",
      "components/ai/**/*.test.tsx",
      "components/workspace/**/*.test.tsx",
      "lib/api-client.test.tsx",
      "lib/browser-verify/**/*.test.ts",
      "lib/serial-service.connection.test.ts",
    ],
    testTimeout: 10000,
  },
});
