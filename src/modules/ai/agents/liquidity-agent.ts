import type { InvestigationState } from "./types";
import { LiquidityModel } from "../models/liquidity-model";
import { validateObservations } from "../evidence";
import { analysisTime, sourced, unavailable } from "./report";

export async function liquidityAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const validated = validateObservations(state.observations ?? {}, state, Date.parse(analysisTime(state)));
  const observation = validated.liquidity, quoteSource = validated.quote, quote = quoteSource?.quote;
  const quoteText = quote ? `Provider quote ${quote.quoteId}: ${quote.amountIn} raw ${quote.tokenIn} → ${quote.expectedOut} raw ${quote.tokenOut}; minimum ${quote.minOut}; expires ${quote.expiresAt}. Price impact ${quote.priceImpactBps === null ? "unavailable" : `${quote.priceImpactBps} bps`}. Reported fee ${quote.feeAmount ?? "unavailable"} ${quote.feeUnit ?? "unknown units"}. No AI uplift or all-in network cost is inferred.` : "Trade-specific price impact unavailable.";
  if (!observation) {
    if (!quoteSource) return { liquidityReport: unavailable("liquidity", "Pool evidence unavailable; no price-derived liquidity or fabricated history substituted.", state) };
    return { liquidityReport: { role: "liquidity", status: "PARTIAL", method: "quote-evidence/v1", recommendation: "INVESTIGATE", confidence: 0,
      reasoning: quoteText + " Pool depth and turnover evidence unavailable; no aggregate liquidity risk computed.",
      evidence: [sourced("liquidity", quoteText, quoteSource)], timestamp: analysisTime(state) } };
  }
  const score = new LiquidityModel().predict({ tvl: observation.tvlUsd, volume24h: observation.volume24hUsd,
    tvl7daysAgo: observation.tvl7daysAgoUsd, volumeHistory: observation.volumeHistoryUsd });
  const impact = quote?.priceImpactBps ?? observation.quotePriceImpactBps;
  const missingQuote = impact === undefined;
  return { poolLiquidity: observation.tvlUsd, volume24h: observation.volume24hUsd, liquidityReport: {
    role: "liquidity", status: "AVAILABLE", method: "pool-heuristic/v3", confidence: 20 * [true, true, observation.tvl7daysAgoUsd !== undefined, observation.volumeHistoryUsd !== undefined, !missingQuote].filter(Boolean).length,
    riskScore: score.slippageRisk,
    recommendation: missingQuote ? "INVESTIGATE" : score.slippageRisk >= 65 ? "REJECT" : "INVESTIGATE",
    reasoning: ["Pool depth/turnover heuristic; TVL cannot establish executable concentrated-liquidity slippage.",
      observation.tvl7daysAgoUsd === undefined ? "Liquidity trend unavailable." : "Liquidity trend uses observed historical TVL.",
      observation.volumeHistoryUsd === undefined ? "Volume trend unavailable." : "Volume trend uses observed history.",
      quoteText, ...score.warnings].join(" "),
    evidence: [sourced("liquidity", `TVL USD: ${observation.tvlUsd}; 24h volume USD: ${observation.volume24hUsd}`, observation), ...(quoteSource ? [sourced("liquidity", quoteText, quoteSource)] : [])],
    timestamp: analysisTime(state),
  } };
}
