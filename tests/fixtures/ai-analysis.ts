import type { InvestigationState } from "@/modules/ai/agents/types";

export const ANALYSIS_NOW = Date.parse("2026-12-06T01:00:00Z");
const timestamp = new Date(ANALYSIS_NOW).toISOString();
const origin = { chainId: 296 as const, tokenAddress: "0.0.123", source: "test-only observations", observedAt: timestamp, blockRef: "test-only block", payloadDigest: "b".repeat(64) };
export function stressFixture(): InvestigationState {
  return { tokenSymbol: "TEST", tokenAddress: "0.0.123", chainId: 296, analysisAt: timestamp, errors: [], observations: {
    market: { ...origin, priceUsd: 2, volume24hUsd: 5000, history: Array.from({ length: 60 }, (_, i) => ({ timestamp: ANALYSIS_NOW - (59 - i) * 60000, price: 1 + i / 100 })) },
    security: { ...origin, verified: true, sourceCode: "test fixture source", warnings: [] },
    liquidity: { ...origin, tvlUsd: 100000, volume24hUsd: 10000, tvl7daysAgoUsd: 110000, volumeHistoryUsd: [1, 2, 3, 4, 5, 6, 7], quotePriceImpactBps: 10 },
    stress: { ...origin, amountInRaw: "1000000", tokenIn: "HBAR", tokenOut: "0.0.123", principalUsdMicros: "1000000000", grossOutputUsdMicros: "1100000000",
      gasUsdMicros: "10000000", protocolFeeUsdMicros: "2000000", serviceFeeUsdMicros: "3000000", transferFeeUsdMicros: "1000000", exitFeeUsdMicros: "4000000",
      quoteExpiresAt: new Date(ANALYSIS_NOW + 90000).toISOString(), maxLossBps: 500, maxPoolShareBps: 1000 },
  } };
}
