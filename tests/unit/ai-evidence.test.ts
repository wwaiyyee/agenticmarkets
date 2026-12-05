import { describe, expect, it } from "vitest";
import { validateObservations } from "@/modules/ai/evidence";
import { liquidityAgentNode } from "@/modules/ai/agents/liquidity-agent";
import { securityAgentNode } from "@/modules/ai/agents/security-agent";
import { simulationAgentNode } from "@/modules/ai/agents/simulation-agent";
import { marketAgentNode } from "@/modules/ai/agents/market-agent";
import { decisionAgentNode } from "@/modules/ai/agents/decision-agent";
import { calculateIndicators } from "@/modules/ai/analysis/indicators";

const now = Date.parse("2026-12-06T01:00:00Z");
const state = { tokenSymbol: "TEST", tokenAddress: "0.0.123", chainId: 296, analysisAt: new Date(now).toISOString(), errors: [] };
const origin = { chainId: 296 as const, tokenAddress: state.tokenAddress, source: "test fixture", observedAt: state.analysisAt, blockRef: "test-block", payloadDigest: "a".repeat(64) };

describe("specialist evidence boundaries", () => {
  it("keeps missing measurements unknown, never replacing them with estimates", async () => {
    for (const node of [marketAgentNode, liquidityAgentNode, securityAgentNode, simulationAgentNode, decisionAgentNode]) {
      const update = await node(state);
      const report = Object.values(update).find(value => typeof value === "object" && value && "role" in value);
      expect(report).toMatchObject({ status: "UNAVAILABLE", recommendation: "INVESTIGATE", confidence: 0 });
      expect(report).not.toHaveProperty("riskScore");
    }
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
  it("preserves zero RSI and rejects invalid prices", () => {
    expect(calculateIndicators(Array.from({ length: 60 }, (_, i) => 100 - i)).rsi).toBe(0);
    expect(() => calculateIndicators(Array(60).fill(NaN))).toThrow();
  });
});
