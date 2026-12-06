import { expect, it } from "vitest";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { decisionAgentNode } from "@/modules/ai/agents/decision-agent";
import { InternalReportSchema } from "@/modules/ai/agents/report";
import { ANALYSIS_NOW, stressFixture } from "../fixtures/ai-analysis";
it("retains source references through derived market, red-team, simulation and decision findings", async () => {
  const fixture = stressFixture();
  const result = await runInvestigation(fixture.tokenSymbol, fixture.tokenAddress, fixture.chainId, { now: () => ANALYSIS_NOW, loadObservations: async () => fixture.observations! });
  const digest = fixture.observations!.market!.payloadDigest;
  expect(result.marketReport?.status).toBe("AVAILABLE");
  expect(result.marketReport?.evidence.filter(item => item.type === "technical").every(item => item.payloadDigest === digest)).toBe(true);
  for (const report of [result.redteamReport, result.simulationReport, result.decisionReport]) {
    expect(InternalReportSchema.safeParse(report).success).toBe(true);
    expect(report?.evidence.some(item => item.payloadDigest === digest)).toBe(true);
    expect(new Set(report?.evidence.map(item => JSON.stringify(item))).size).toBe(report?.evidence.length);
  }
  expect(result.simulationReport?.evidence.length).toBeLessThan(40);
  expect(result.stressResults?.results).toHaveLength(100);
});
it("synthesizes a source-backed partial quote without treating missing primary reports as approval", async () => {
  const state = stressFixture();
  state.liquidityReport = { role: "liquidity", status: "PARTIAL", method: "quote-evidence/v1", recommendation: "INVESTIGATE", confidence: 0,
    reasoning: "Real quote is available; pool depth unknown", timestamp: new Date(ANALYSIS_NOW).toISOString(),
    evidence: [{ type: "liquidity", value: "Quote reference", source: "test-only provider", observedAt: new Date(ANALYSIS_NOW).toISOString(), payloadDigest: "a".repeat(64) }] };
  const { decisionReport } = await decisionAgentNode(state);
  expect(decisionReport?.status).toBe("AVAILABLE"); expect(decisionReport?.riskScore).toBeTypeOf("number");
  expect(decisionReport?.reasoning).toContain("pool depth unknown");
  expect(decisionReport?.recommendation).toBe("INVESTIGATE");
});
