import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

// Local queues must survive both dev restarts and production build cleanup.
if (process.env.NODE_ENV !== "production") {
  process.env.WORKFLOW_TARGET_WORLD ??= "local";
  process.env.WORKFLOW_LOCAL_DATA_DIR ??= ".workflow-data";
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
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

export default withWorkflow(nextConfig);
