/**
 * Verified Hedera Testnet SaucerSwap V1 allowlist (protocol constants, not runtime results).
 *
 * Source: https://docs.saucerswap.finance/developers/contracts.md, cross-checked on
 * 2026-12-06 against the public Testnet mirror: each contract exists, is not deleted
 * and has bytecode; WHBAR (8 decimals) and SAUCE (6 decimals) are live fungible tokens;
 * factory.getPair(WHBAR, SAUCE) returned pair 0.0.2656382 with non-zero reserves.
 * Never substitute mainnet IDs. Adding a token requires repeating this verification.
 */
export const SAUCERSWAP_TESTNET = {
  network: "hedera-testnet",
  routerV1: "0.0.19264",
  factoryV1: "0.0.9959",
  whbarToken: "0.0.15058",
  /** SaucerSwap V1 pairs charge 0.30% on the input amount. */
  lpFeeBps: 30,
  tokens: {
    "0.0.15058": { symbol: "WHBAR", decimals: 8 },
    "0.0.1183558": { symbol: "SAUCE", decimals: 6 },
  },
  /** Output tokens AURA may quote/swap to from HBAR. */
  allowedTokenOut: ["0.0.1183558"],
} as const;

/** Hedera entity 0.0.n as its long-zero EVM address. */
export function entityToEvmAddress(entityId: string): `0x${string}` {
  const match = /^0\.0\.([1-9]\d{0,18})$/.exec(entityId);
  if (!match) throw new Error("Expected a 0.0.n entity ID");
  return `0x${BigInt(match[1]).toString(16).padStart(40, "0")}`;
}

/** Long-zero EVM address back to 0.0.n; non long-zero addresses are rejected. */
export function evmAddressToEntity(address: string): string {
  if (!/^0x0{24}[0-9a-fA-F]{16}$/.test(address)) throw new Error("Expected a long-zero EVM address");
  return `0.0.${BigInt(address).toString(10)}`;
}
