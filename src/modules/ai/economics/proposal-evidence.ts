import "server-only";
import { z } from "zod";
import { sha256Hex, canonicalizeJson } from "@/shared/canonical";
import { PROPOSAL, assessEconomics } from "./gate";
const rawAmount = z.string().regex(/^(0|[1-9]\d*)$/);
const asset = z.object({ id: z.string(), decimals: z.number().int().min(0).max(18) });
const poolSchema = z.object({ id: z.number().int(), contractId: z.string(), tokenA: asset, tokenB: asset, tokenReserveA: rawAmount, tokenReserveB: rawAmount });

/** Pool inventory is evidence of reported reserves, never an executable swap quote. */
export async function collectProposalEvidence(signal: AbortSignal) {
  const checkedAt = new Date().toISOString();
  const comparisonId = `proposal-${crypto.randomUUID()}`;
  const economicAssessment = assessEconomics({ comparisonId,
    baselineMethod: "Predeclared standard direct SaucerSwap route for the same actor, amount, pair and liquidity snapshot" });
  const diagnostics: string[] = [];
  let token: { tokenId: string; symbol: string; name: string; decimals: number } | null = null;
  let pools: { contractId: string; hbarReserveTinybar: string; usdcReserveRaw: string; inputExceedsHbarReserve: boolean }[] = [];
  const responses = await Promise.allSettled([
    fetch(`https://testnet.mirrornode.hedera.com/api/v1/tokens/${PROPOSAL.tokenOut}`, { signal, cache: "no-store" }),
    fetch("https://test-api.saucerswap.finance/pools", { signal, cache: "no-store", headers: process.env.SAUCERSWAP_API_KEY ? { "x-api-key": process.env.SAUCERSWAP_API_KEY } : {} }),
  ]);
  try {
    const r = responses[0]; if (r.status !== "fulfilled" || !r.value.ok) throw new Error();
    const metadata = z.object({ token_id: z.literal(PROPOSAL.tokenOut), symbol: z.literal("USDC"), name: z.string(), decimals: z.literal("6"), deleted: z.literal(false) }).parse(await r.value.json());
    token = { tokenId: metadata.token_id, symbol: metadata.symbol, name: metadata.name, decimals: 6 };
  } catch { diagnostics.push("Destination identity, decimals or deletion status could not be verified on Testnet Mirror Node."); }
  try {
    const r = responses[1]; if (r.status !== "fulfilled" || !r.value.ok) throw new Error();
    const rows = z.array(z.unknown()).parse(await r.value.json());
    pools = rows.flatMap(row => {
      const p = poolSchema.safeParse(row); if (!p.success) return [];
      const pool = p.data;
      const aIn = pool.tokenA.id === "0.0.15058" && pool.tokenA.decimals === 8 && pool.tokenB.id === PROPOSAL.tokenOut && pool.tokenB.decimals === 6;
      const bIn = pool.tokenB.id === "0.0.15058" && pool.tokenB.decimals === 8 && pool.tokenA.id === PROPOSAL.tokenOut && pool.tokenA.decimals === 6;
      if (!aIn && !bIn) return [];
      const reserve = aIn ? pool.tokenReserveA : pool.tokenReserveB;
      return [{ contractId: pool.contractId, hbarReserveTinybar: reserve, usdcReserveRaw: aIn ? pool.tokenReserveB : pool.tokenReserveA,
        inputExceedsHbarReserve: BigInt(PROPOSAL.amountInTinybar) > BigInt(reserve) }];
    });
    if (!pools.length) diagnostics.push("No matching direct V1 pool found. This is not an exhaustive V2 or multi-hop route search.");
  } catch { diagnostics.push("SaucerSwap Testnet V1 pool inventory unavailable."); }
  // Even valid token/pool evidence cannot substitute for missing quote, fee and cost proofs.
  return { comparisonId, checkedAt, economicAssessment, token, pools,
    snapshotDigest: sha256Hex(canonicalizeJson({ token, pools, checkedAt })),
    scope: "Reported Testnet V1 reserves; wrapped-HBAR pool context. No route optimization, executable quote, fee billing or swap was performed.",
    diagnostics,
    sourceLinks: ["https://testnet.mirrornode.hedera.com/api/v1/tokens/0.0.429274", "https://test-api.saucerswap.finance/pools"],
  };
}
