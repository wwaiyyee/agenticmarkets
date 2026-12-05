import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  webpack(config) {
    // RainbowKit imports wagmi's connector barrel. Only the injected MetaMask
    // connector is configured; exclude unused SDK/QR fallback implementations.
    // Revisit these exclusions before enabling any additional connector.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@base-org/account": false,
      "@metamask/sdk": false,
      "@walletconnect/ethereum-provider": false,
    };
    return config;
  },
};

export default nextConfig;
