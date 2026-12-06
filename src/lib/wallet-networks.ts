/** Public login/network allowlist; no RPC endpoints or server configuration. */
export const SUPPORTED_WALLET_CHAIN_IDS = [296, 11155111] as const;
export function isSupportedWalletChain(chainId: number | undefined): chainId is (typeof SUPPORTED_WALLET_CHAIN_IDS)[number] {
  return SUPPORTED_WALLET_CHAIN_IDS.some(id => id === chainId);
}
