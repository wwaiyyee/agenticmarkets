import { createConfig, http } from "wagmi";
import { hederaTestnet } from "wagmi/chains";
import { createMetaMaskConnector } from "./metaMaskConnector";

export const connectionChain = hederaTestnet;
// Sepolia remains a future swap target; it is not exposed in RainbowKit's entry UI.
export const walletChains = [hederaTestnet] as const;

export function createWalletConfig() {
  return createConfig({
    chains: walletChains,
    connectors: [createMetaMaskConnector()],
    multiInjectedProviderDiscovery: false,
    ssr: true,
    transports: {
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
