import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    // Keep wagmi imports transformable for explicit test-only connector/action mocks.
    server: { deps: { inline: ["wagmi", "@wagmi/core", "@wagmi/connectors"] } },
  },
});
