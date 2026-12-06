import { describe, expect, it } from "vitest";
import { bindTradeQuote } from "@/modules/ai/trade-quote";
import { validateObservations } from "@/modules/ai/evidence";
import { liquidityAgentNode } from "@/modules/ai/agents/liquidity-agent";
import { runStressSuite } from "@/modules/ai/simulation/engine";
import type { SwapQuote, TradeRequest } from "@/shared/types";
import { ANALYSIS_NOW, stressFixture } from "../fixtures/ai-analysis";

const request: TradeRequest = { investigationId: "test-trade", userAddress: `0x${"1".repeat(40)}`, network: "hedera-testnet", executionMode: "AGENT_AUTONOMOUS",
  tokenIn: "HBAR", tokenOut: "0.0.123", amountIn: "100000000", slippageBps: 100, createdAt: new Date(ANALYSIS_NOW).toISOString(), schemaVersion: "1.0.0" };
const quote: SwapQuote = { quoteId: "test-quote", provenance: "LIVE", network: "hedera-testnet", provider: "test-only provider", routeSummary: "test-only route",
  actor: "0.0.2", tokenIn: "HBAR", tokenOut: "0.0.123", amountIn: request.amountIn, expectedOut: "1000000", minOut: "990000", priceImpactBps: 42,
  feeAmount: "300000", feeUnit: "tinybar LP fee only", routeDigest: "c".repeat(64), createdAt: request.createdAt, expiresAt: new Date(ANALYSIS_NOW + 30000).toISOString() };

describe("trusted trade quote to specialist evidence", () => {
  it("rejects wrong actor, token, amount, expired quotes and digest tampering", () => {
    for (const patch of [{ actor: "0.0.3" }, { tokenOut: "0.0.999" }, { amountIn: "100000001" }, { minOut: "989999" }, { expiresAt: request.createdAt }]) {
      expect(() => bindTradeQuote({ ...quote, ...patch }, request, "0.0.2", ANALYSIS_NOW)).toThrow();
    }
    const source = bindTradeQuote(quote, request, "0.0.2", ANALYSIS_NOW);
    const state = stressFixture();
    expect(() => validateObservations({ quote: { ...source, payloadDigest: "f".repeat(64) } }, state, ANALYSIS_NOW)).toThrow("digest mismatch");
  });
  it("uses actual quoted impact and expiry while leaving benefit/cost results unknown", async () => {
    const source = bindTradeQuote(quote, request, "0.0.2", ANALYSIS_NOW);
    const state = { ...stressFixture(), observations: { quote: source } };
    const liquidity = (await liquidityAgentNode(state)).liquidityReport!;
    expect(liquidity.status).toBe("PARTIAL");
    expect(liquidity.riskScore).toBeUndefined();
    expect(liquidity.reasoning).toContain("42 bps");
    const stress = runStressSuite(state);
    expect(stress.total).toBe(100);
    expect(stress.results.find(q => q.id === "S001")).toMatchObject({ status: "FAIL", failureKind: "MISSING_EVIDENCE" });
    expect(stress.results.filter(q => q.category === "expiry").every(q => q.failureKind !== "MISSING_EVIDENCE")).toBe(true);
    expect(stress.results.some(q => q.category === "expiry" && q.status === "FAIL")).toBe(true);
  });
  it("never converts TVL-only fixed-size sensitivity into slippage warnings or full strength", async () => {
    const state = stressFixture();
    delete state.observations!.stress;
    state.observations!.liquidity!.tvlUsd = 10;
    delete state.observations!.liquidity!.quotePriceImpactBps;
    delete state.observations!.liquidity!.tvl7daysAgoUsd;
    delete state.observations!.liquidity!.volumeHistoryUsd;
    const report = (await liquidityAgentNode(state)).liquidityReport!;
    expect(report.reasoning).not.toMatch(/\$1k|\$10k|100\.00%|5\.47%/);
    expect(report.confidence).toBe(40);
    expect(report.reasoning).toContain("Trade-specific price impact unavailable");
  });
});
