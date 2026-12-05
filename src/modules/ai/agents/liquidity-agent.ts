import type { InvestigationState } from "./types";
import { LiquidityModel } from "../models/liquidity-model";
import { validateObservations } from "../evidence";
import { analysisTime, sourced, unavailable } from "./report";

export async function liquidityAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const observation = validateObservations(state.observations ?? {}, state, Date.parse(analysisTime(state))).liquidity;
  if (!observation) return { liquidityReport: unavailable("liquidity", "Pool evidence unavailable; no price-derived liquidity or fabricated history substituted.", state) };
  const score = new LiquidityModel().predict({ tvl: observation.tvlUsd, volume24h: observation.volume24hUsd,
    tvl7daysAgo: observation.tvl7daysAgoUsd, volumeHistory: observation.volumeHistoryUsd });
  const missingQuote = observation.quotePriceImpactBps === undefined;
  return { poolLiquidity: observation.tvlUsd, volume24h: observation.volume24hUsd, liquidityReport: {
    role: "liquidity", status: "AVAILABLE", method: "pool-heuristic/v2", confidence: score.confidence,
    riskScore: score.slippageRisk,
    recommendation: missingQuote ? "INVESTIGATE" : score.slippageRisk >= 65 ? "REJECT" : "INVESTIGATE",
    reasoning: ["Pool depth/turnover heuristic; TVL cannot establish executable concentrated-liquidity slippage.",
      observation.tvl7daysAgoUsd === undefined ? "Liquidity trend unavailable." : "Liquidity trend uses observed historical TVL.",
      observation.volumeHistoryUsd === undefined ? "Volume trend unavailable." : "Volume trend uses observed history.",
      missingQuote ? "Trade-specific price impact unavailable." : `Provider price impact: ${observation.quotePriceImpactBps} bps.`, ...score.warnings].join(" "),
    evidence: [sourced("liquidity", `TVL USD: ${observation.tvlUsd}; 24h volume USD: ${observation.volume24hUsd}`, observation)],
    timestamp: analysisTime(state),
  } };
}
