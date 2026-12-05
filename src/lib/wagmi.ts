import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { metaMaskWallet, rainbowWallet, walletConnectWallet } from "@rainbow-me/rainbowkit/wallets";
import { http } from "wagmi";
import { hederaTestnet } from "wagmi/chains";

export const connectionChain = hederaTestnet;
// Sepolia remains a future swap target; it is not exposed in RainbowKit's entry UI.
export const walletChains = [hederaTestnet] as const;
// WalletConnect project IDs are public browser configuration, not signing keys.
export const walletConnectProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "10b9d36199b9dabd0d4a197c971f0603";

export function createWalletConfig() {
  return getDefaultConfig({
    appName: "AURA",
    projectId: walletConnectProjectId,
    chains: walletChains,
    wallets: [{ groupName: "Recommended", wallets: [metaMaskWallet, rainbowWallet, walletConnectWallet] }],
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
