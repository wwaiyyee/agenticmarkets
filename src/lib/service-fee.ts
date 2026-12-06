/**
 * AURA service fee: a published protocol constant, shown before the owner approves.
 * It applies only to a swap that executes. It is NOT collected on testnet: no payment is
 * requested, signed or verified, and the economics gate stays NOT_APPLICABLE until a real
 * collection path exists (WEB-07, after P0 and a team scope decision).
 */
export const SERVICE_FEE_BPS = 30;
export const SERVICE_FEE_COLLECTED = false;
export const serviceFeeLabel = `${(SERVICE_FEE_BPS / 100).toFixed(1)}%`;

/** Fee in the input token's raw units, rounded down. Undefined for anything but a positive integer string. */
export function serviceFeeRaw(amountIn: string | undefined): string | undefined {
  if (!amountIn || !/^\d+$/.test(amountIn) || BigInt(amountIn) === 0n) return undefined;
  return ((BigInt(amountIn) * BigInt(SERVICE_FEE_BPS)) / 10_000n).toString();
}
