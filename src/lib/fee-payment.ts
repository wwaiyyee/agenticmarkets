"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { getAccount, sendTransaction, switchChain } from "wagmi/actions";
import { wagmiConfig } from "./wagmi";

const HEDERA_TESTNET = 296;
export const FeeScheduleSchema = z.discriminatedUnion("enabled", [
  z.object({ enabled: z.literal(false) }).passthrough(),
  z.object({ enabled: z.literal(true), chainId: z.literal(HEDERA_TESTNET), recipientAccountId: z.string(), recipientEvm: z.string().regex(/^0x[0-9a-fA-F]{40}$/), analysisFeeTinybars: z.string().regex(/^\d+$/), swapFeeBps: z.number().int().positive() }),
]);
export type FeeSchedule = z.infer<typeof FeeScheduleSchema>;

/** The server's published fee schedule. Unknown or unreachable means fees are treated as off in the UI; the server still enforces them. */
export function useFeeSchedule(): FeeSchedule {
  const [schedule, setSchedule] = useState<FeeSchedule>({ enabled: false });
  useEffect(() => {
    let live = true;
    fetch("/api/fees", { cache: "no-store" }).then(response => response.json()).then(body => {
      const parsed = FeeScheduleSchema.safeParse(body);
      if (live && parsed.success) setSchedule(parsed.data);
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  return schedule;
}

/** Swap fee in tinybars, matching the server: rounded down, at least one tinybar. */
export function swapFee(amountIn: string, bps: number): bigint {
  const fee = (BigInt(amountIn) * BigInt(bps)) / 10_000n;
  return fee > 0n ? fee : 1n;
}

/**
 * Asks the connected wallet to pay a fee in HBAR to AURA's treasury on Hedera Testnet and returns
 * the transaction hash. The JSON-RPC relay counts HBAR in 18 decimals, so tinybars × 10¹⁰.
 */
export async function payFee(schedule: Extract<FeeSchedule, { enabled: true }>, tinybars: bigint): Promise<`0x${string}`> {
  const account = getAccount(wagmiConfig);
  if (!account.address) throw new Error("Connect your wallet to pay the AURA fee.");
  if (account.chainId !== HEDERA_TESTNET) await switchChain(wagmiConfig, { chainId: HEDERA_TESTNET });
  return sendTransaction(wagmiConfig, { chainId: HEDERA_TESTNET, to: schedule.recipientEvm as `0x${string}`, value: tinybars * 10_000_000_000n });
}

/** Short, readable wallet errors (a rejected prompt is the common case). */
export function walletErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/rejected|denied|User rejected/i.test(text)) return "Payment cancelled in your wallet. Nothing was charged.";
  if (/insufficient funds/i.test(text)) return "Not enough HBAR in your wallet on Hedera Testnet for the fee and gas.";
  return text.split("\n")[0].slice(0, 200);
}
