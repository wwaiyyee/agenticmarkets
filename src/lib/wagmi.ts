import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { hederaTestnet, sepolia } from "wagmi/chains";

export const connectionChain = hederaTestnet;
export const walletChains = [hederaTestnet, sepolia] as const;

export function createWalletConfig() {
  return createConfig({
    chains: walletChains,
    connectors: [injected({ target: "metaMask", shimDisconnect: true })],
    multiInjectedProviderDiscovery: false,
    ssr: true,
    transports: {
      [hederaTestnet.id]: http(process.env.NEXT_PUBLIC_HEDERA_TESTNET_RPC_URL || undefined),
      [sepolia.id]: http(process.env.NEXT_PUBLIC_SEPOLIA_RPC_URL || undefined),
    },
  });
}
export const wagmiConfig = createWalletConfig();
declare module "wagmi" {
  interface Register { config: typeof wagmiConfig; }
}
