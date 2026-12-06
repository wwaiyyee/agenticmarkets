import { describe, expect, it } from "vitest";
import { validateObservations } from "@/modules/ai/evidence";
import { liquidityAgentNode } from "@/modules/ai/agents/liquidity-agent";
import { securityAgentNode } from "@/modules/ai/agents/security-agent";
import { simulationAgentNode } from "@/modules/ai/agents/simulation-agent";
import { marketAgentNode } from "@/modules/ai/agents/market-agent";
import { decisionAgentNode } from "@/modules/ai/agents/decision-agent";
import { MarketModel } from "@/modules/ai/models/market-model";
import { calculateIndicators } from "@/modules/ai/analysis/indicators";

const now = Date.parse("2026-12-06T01:00:00Z");
const state = { tokenSymbol: "TEST", tokenAddress: "0.0.123", chainId: 296, analysisAt: new Date(now).toISOString(), errors: [] };
const origin = { chainId: 296 as const, tokenAddress: state.tokenAddress, source: "test fixture", observedAt: state.analysisAt, blockRef: "test-block", payloadDigest: "a".repeat(64) };

describe("specialist evidence boundaries", () => {
  it("keeps missing measurements unknown, never replacing them with estimates", async () => {
    for (const node of [marketAgentNode, liquidityAgentNode, securityAgentNode, decisionAgentNode]) {
      const update = await node(state);
      const report = Object.values(update).find(value => typeof value === "object" && value && "role" in value);
      expect(report).toMatchObject({ status: "UNAVAILABLE", recommendation: "INVESTIGATE", confidence: 0 });
      expect(report).not.toHaveProperty("riskScore");
    }
    const simUpdate = await simulationAgentNode(state);
    expect(simUpdate.simulationReport).toMatchObject({ status: "AVAILABLE", recommendation: "INVESTIGATE", confidence: 0, riskScore: 100 });
  });
  it("rejects foreign-chain, stale, future and nonfinite provider data", () => {
    for (const change of [{ chainId: 11155111 }, { observedAt: new Date(now - 300001).toISOString() }, { observedAt: new Date(now + 1).toISOString() }, { tvlUsd: NaN }, { tokenAddress: "0.0.999" }]) {
      expect(() => validateObservations({ liquidity: { ...origin, tvlUsd: 100, volume24hUsd: 1, ...change } }, state, now)).toThrow();
    }
  });
  it("does not fabricate pool history or claim source screening when absent", async () => {
    const observations = { liquidity: { ...origin, tvlUsd: 100_000, volume24hUsd: 1000 } };
    const result = await liquidityAgentNode({ ...state, observations });
    expect(result.liquidityReport?.reasoning).toContain("Liquidity trend unavailable");
    expect(result.liquidityReport?.reasoning).toContain("Volume trend unavailable");
    expect(result.liquidityReport?.recommendation).toBe("INVESTIGATE");
    const security = await securityAgentNode({ ...state, observations: { security: { ...origin, verified: true, warnings: [] } } });
    expect(security.securityReport?.reasoning).toContain("Source pattern screening unavailable");
  });
  it("keeps technical signals invariant to token price scale and flat prices neutral", () => {
    const prices = Array.from({ length: 100 }, (_, i) => 100 + i + Math.sin(i / 3));
    const scaled = prices.map(price => price / 10000);
    const original = new MarketModel().predict(calculateIndicators(prices), prices.at(-1)!, 100000, prices);
    const rescaled = new MarketModel().predict(calculateIndicators(scaled), scaled.at(-1)!, 100000, scaled);
    expect(rescaled.action).toBe(original.action);
    expect(rescaled.confidence).toBe(original.confidence);
    expect(rescaled.trend).toBe(original.trend);
    const flat = Array(60).fill(1);
    const flatIndicators = calculateIndicators(flat);
    expect(flatIndicators.macd).toEqual({ MACD: 0, signal: 0, histogram: 0 });
    expect(flatIndicators.rsi).toBe(50);
    expect(new MarketModel().predict(flatIndicators, 1, 0, flat).trend).toBe("NEUTRAL");
  });
  it("preserves zero RSI and rejects invalid prices", () => {
    expect(calculateIndicators(Array.from({ length: 60 }, (_, i) => 100 - i)).rsi).toBe(0);
    expect(() => calculateIndicators(Array(60).fill(NaN))).toThrow();
  });
});
