import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AnalysisResults, type AnalysisResult } from "@/components/AnalysisResults";
const report = { status: "AVAILABLE" as const, recommendation: "INVESTIGATE", riskScore: 20, reasoning: "Measured fixture findings", evidence: [{ value: "Observed fixture source", source: "test-only source", observedAt: "2026-12-06T00:00:00Z" }] };
const partial = { ...report, status: "PARTIAL" as const, riskScore: undefined, reasoning: "Quote costs missing" };
const result: AnalysisResult = {
  instrument: { name: "Wrapped HBAR", tokenId: "0.0.15058", network: "Hedera Testnet", note: "Wrapped instrument; not a quote" },
  completedStages: [], errors: [], currentPrice: .05, poolLiquidity: 1000, volume24h: 100,
  chartHistory: [{ timestamp: 1796515200000, price: .04 }, { timestamp: 1796518800000, price: .05 }],
  marketReport: report, securityReport: report, liquidityReport: report, redteamReport: report, simulationReport: partial, decisionReport: partial,
  policy: { decision: "REVIEW", executionEligible: false, executionBlockers: ["Unsigned"] },
  stressResults: { total: 100, passed: 2, failed: 0, unavailable: 98, results: Array.from({ length: 100 }, (_, i) => ({ id: `S${i + 1}`, question: `Test question ${i + 1}`, status: i < 2 ? "PASS" : "UNAVAILABLE", reason: i < 2 ? "Measured" : "Missing cost input" })) },
};
afterEach(cleanup);
it("visualizes genuine response values, keeps unknown risk unplotted and offers readable sourced findings", () => {
  render(<AnalysisResults result={result} />);
  expect(screen.getByRole("img", { name: /Observed price from/ })).toBeTruthy();
  expect(screen.getByText("4/6 complete · 2 need more evidence")).toBeTruthy();
  expect(screen.getAllByText("Not computed")).toHaveLength(2);
  expect(screen.getByText(/2 PASS · 98 FAIL/)).toBeTruthy();
  expect(screen.getByText(/Decision readiness: FAIL/)).toBeTruthy();
  expect(screen.getAllByText(/Observed fixture source/)).toHaveLength(6);
  expect(screen.getByRole("heading", { name: "Simulation findings" })).toBeTruthy();
  expect(screen.getAllByText("Quote costs missing").length).toBeGreaterThan(0);
  expect(screen.getByRole("progressbar", { name: "Stress checks processed" }).getAttribute("aria-valuenow")).toBe("100");
  expect(screen.getByRole("heading", { name: "S100 · Test question 100" })).toBeTruthy();
  expect(screen.getAllByText(/Missing cost input/).length).toBeGreaterThan(0);
  expect(document.querySelector("details")).toBeNull();
});
