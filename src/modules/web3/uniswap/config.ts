/**
 * Verified Ethereum Sepolia Uniswap allowlist (protocol constants, not runtime results).
 *
 * Sources: https://developers.uniswap.org/docs/trading/swapping-api/supported-chains
 * (Sepolia 11155111, Universal Router 2.1.2) and the Trading API OpenAPI spec at
 * https://trade-api.gateway.uniswap.org/v1/api.json. Cross-checked on 2026-12-06 through
 * the configured Sepolia RPC: router and Permit2 have bytecode; USDC reports symbol USDC
 * and 6 decimals. A live CLASSIC quote ETH -> USDC routed through a single v4 pool.
 *
 * Only native ETH input is allowed, so the user lane needs no ERC-20 approval or Permit2
 * signature. Adding a token requires repeating this verification.
 */
export const UNISWAP_SEPOLIA = {
  network: "ethereum-sepolia",
  chainId: 11155111,
  apiBase: "https://trade-api.gateway.uniswap.org/v1",
  universalRouterVersion: "2.1.2",
  universalRouter: "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  nativeEth: "0x0000000000000000000000000000000000000000",
  /** WETH9 on Sepolia (symbol WETH, 18 decimals, verified by RPC); v3 routes wrap ETH into it. */
  weth: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14",
  /** Standard Uniswap v3 fee tiers accepted in a single-hop path. */
  v3FeeTiers: [100, 500, 3000, 10000],
  tokens: {
    "0x0000000000000000000000000000000000000000": { symbol: "ETH", decimals: 18 },
    "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238": { symbol: "USDC", decimals: 6 },
  },
  allowedTokenIn: ["0x0000000000000000000000000000000000000000"],
  allowedTokenOut: ["0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"],
  protocols: ["V2", "V3", "V4"],
} as const;

/** The allowlisted checksummed address for a token, or undefined when it is not allowlisted. */
export function allowlistedToken(list: readonly string[], address: string): string | undefined {
  return list.find(token => token.toLowerCase() === address.toLowerCase());
}

export function sameAddress(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}
