import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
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
