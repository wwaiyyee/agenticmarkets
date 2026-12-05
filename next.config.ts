import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: __dirname,
  // Repository instructions are frozen; Next.js must not generate agent blocks.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Keep production checks from overwriting assets served by a running dev server.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  webpack(config) {
    // Base is not in the configured wallet list. The other exclusions are
    // optional native-device storage and server-side pretty logging only.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@base-org/account": false,
      "@react-native-async-storage/async-storage": false,
      "pino-pretty": false,
    };
    return config;
  },
};

export default nextConfig;
