import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
    // Transform the connector imports so SDK-edge mocks also intercept their
    // dynamic imports; tests must never initialize real relay connections.
    server: { deps: { inline: ["@rainbow-me/rainbowkit", "wagmi", "@wagmi/core", "@wagmi/connectors"] } },
  },
});
