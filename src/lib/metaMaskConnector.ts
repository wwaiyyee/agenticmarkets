import type { Wallet } from "@rainbow-me/rainbowkit";
import { createConnector, injected } from "wagmi";

type BrowserWallet = { isMetaMask?: boolean; isPhantom?: boolean; providers?: BrowserWallet[] };

export function createMetaMaskConnector() {
  const ethereum = (globalThis as { window?: { ethereum?: BrowserWallet } }).window?.ethereum;
  const installed = [ethereum, ...(ethereum?.providers ?? [])].some(provider => provider?.isMetaMask && !provider.isPhantom);
  const wallet: Wallet = {
    id: "metaMask",
    name: "MetaMask",
    rdns: "io.metamask",
    iconUrl: "/metamask.svg",
    iconBackground: "#fff",
    installed,
    downloadUrls: { browserExtension: "https://metamask.io/download/" },
    createConnector: walletDetails => createConnector(config => ({
      ...injected({ target: "metaMask", shimDisconnect: true })(config),
      ...walletDetails,
    })),
  };
  const { createConnector: connector, ...details } = wallet;
  // RainbowKit's public custom-wallet metadata keeps the injected-only path
  // available without a WalletConnect SDK, QR fallback or project ID.
  return connector({ rkDetails: {
    ...details,
    index: 0,
    groupIndex: 0,
    groupName: "MetaMask",
    isRainbowKitConnector: true,
  } });
}
