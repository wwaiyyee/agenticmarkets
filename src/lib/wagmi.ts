import { createConfig, http, injected } from "wagmi";
import { hederaTestnet, sepolia } from "wagmi/chains";

export const connectionChain = hederaTestnet;
// Sepolia is retained for a future explicit swap step, not the connection UI.
export const walletChains = [hederaTestnet, sepolia] as const;

export function createWalletConfig() {
  return createConfig({
    chains: walletChains,
    connectors: [injected({ target: "metaMask", shimDisconnect: true })],
    multiInjectedProviderDiscovery: false,
    ssr: true,
    transports: {
      [sepolia.id]: http(process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || undefined),
      [hederaTestnet.id]: http(process.env.NEXT_PUBLIC_HEDERA_TESTNET_RPC_URL || undefined),
    },
  });
}

export const wagmiConfig = createWalletConfig();

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
