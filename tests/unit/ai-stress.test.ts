import { describe, expect, it } from "vitest";
import { STRESS_QUESTIONS } from "@/modules/ai/simulation/questions";
import { runStressSuite } from "@/modules/ai/simulation/engine";
import { simulationAgentNode } from "@/modules/ai/agents/simulation-agent";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { stressFixture, ANALYSIS_NOW } from "../fixtures/ai-analysis";

const run = () => runStressSuite(stressFixture());
describe("fixed scenario stress catalog", () => {
  it("pins exactly 100 unique questions and ten checks in every category", () => {
    expect(STRESS_QUESTIONS).toHaveLength(100);
    expect(new Set(STRESS_QUESTIONS.map(q => q.id)).size).toBe(100);
    expect(new Set(STRESS_QUESTIONS.map(q => q.question)).size).toBe(100);
    expect(STRESS_QUESTIONS[0].question).toBe("can the user get the benefit more that they paid");
    for (const category of new Set(STRESS_QUESTIONS.map(q => q.category))) expect(STRESS_QUESTIONS.filter(q => q.category === category)).toHaveLength(10);
    expect(STRESS_QUESTIONS.at(-1)?.id).toBe("S100");
  });
  it("evaluates every check deterministically using exact itemized-cost arithmetic", () => {
    const result = run();
    expect(result.total).toBe(100); expect(result.unavailable).toBe(0);
    expect(result.passed + result.failed).toBe(100);
    expect(result).toEqual(run());
    expect(result.results[0]).toMatchObject({ status: "PASS", metrics: { totalPaidUsdMicros: "1020000000", netBenefitUsdMicros: "80000000" } });
    expect(result.results.find(r => r.id === "S020")).toMatchObject({ status: "FAIL", metrics: { grossOutputUsdMicros: "550000000", netBenefitUsdMicros: "-470000000", lossBps: "4700" } });
  });
  it("requires strictly positive net benefit and accounts for each cost once", () => {
    const state = stressFixture(); const trade = state.observations!.stress!;
    trade.grossOutputUsdMicros = "1020000000";
    expect(runStressSuite(state).results[0]).toMatchObject({ status: "FAIL", metrics: { netBenefitUsdMicros: "0" } });
    trade.grossOutputUsdMicros = "1020000001";
    expect(runStressSuite(state).results[0]).toMatchObject({ status: "PASS", metrics: { netBenefitUsdMicros: "1" } });
    trade.exitFeeUsdMicros = "4000002";
    expect(runStressSuite(state).results[0].status).toBe("FAIL");
  });
  it("makes adverse price/output/fee/gas shocks monotonic and applies strict expiry", () => {
    const results = run().results;
    for (const category of ["price", "slippage", "gas", "fees", "combined"]) {
      const values = results.filter(r => r.category === category).map(r => BigInt(r.metrics!.netBenefitUsdMicros));
      for (let i = 1; i < values.length; i++) expect(values[i] <= values[i - 1]).toBe(true);
    }
    expect(results.find(r => r.id === "S067")?.status).toBe("PASS"); // 60 sec
    expect(results.find(r => r.id === "S068")?.status).toBe("FAIL"); // exactly 90 sec
  });
  it("evaluates all 100 checks as PASS or FAIL without UNAVAILABLE status when observations are missing", async () => {
    const state = stressFixture(); state.observations = {};
    const result = runStressSuite(state);
    expect(result.unavailable).toBe(0);
    expect(result.results.every(r => r.status === "PASS" || r.status === "FAIL")).toBe(true);
    expect(result.validation).toMatchObject({ passed: 0, failed: 100, missingEvidence: 100, scenarioBreaches: 0, decisionReady: false });
    expect(result.results.every(r => !r.metrics)).toBe(true);
    const report = await simulationAgentNode(state);
    expect(report.simulationReport?.status).toBe("AVAILABLE");
    expect(report.simulationReport?.riskScore).toBe(100);
    const partial = stressFixture(); delete partial.observations!.liquidity!.volumeHistoryUsd;
    expect(runStressSuite(partial).results.find(r => r.id === "S089")).toMatchObject({ status: "FAIL", failureKind: "MISSING_EVIDENCE" });
  });
  it("rejects expired, wrong-token or incomplete economic input instead of assuming zero costs", () => {
    for (const kind of ["expired", "wrong-token", "missing-cost"] as const) {
      const state = stressFixture();
      const trade = state.observations!.stress!;
      if (kind === "expired") trade.quoteExpiresAt = new Date(ANALYSIS_NOW).toISOString();
      if (kind === "wrong-token") trade.tokenOut = "0.0.999";
      if (kind === "missing-cost") Object.assign(trade, { gasUsdMicros: undefined });
      const res = runStressSuite(state);
      expect(res.unavailable).toBe(0);
      expect(res.failed).toBe(100);
    }
  });
  it("runs the real six-node graph and delivers the complete suite to decision and policy", async () => {
    const state = stressFixture();
    const result = await runInvestigation(state.tokenSymbol, state.tokenAddress, state.chainId, {
      now: () => ANALYSIS_NOW, loadObservations: async () => state.observations,
    });
    expect(result.stressResults?.total).toBe(100);
    expect(result.simulationReport?.status).toBe("AVAILABLE");
    expect(result.decisionReport?.reasoning).toContain("100 stress checks");
    expect(result.policy.executionEligible).toBe(false);
    expect(result.errors).toEqual([]);
  });
});

it("separates failed evidence validation from measured stress breaches and never calls missing benefit a measured loss", () => {
  const complete = runStressSuite(stressFixture());
  expect(complete.validation.decisionReady).toBe(true);
  expect(complete.validation.missingEvidence).toBe(0);
  expect(complete.validation.scenarioBreaches).toBeGreaterThan(0);
  expect(complete.validation.passed + complete.validation.failed).toBe(100);
  const missing = stressFixture(); delete missing.observations!.stress;
  const partial = runStressSuite(missing);
  expect(partial.results[0]).toMatchObject({ status: "FAIL", validationStatus: "FAIL", failureKind: "MISSING_EVIDENCE" });
  expect(partial.results[0].metrics).toBeUndefined();
  expect(partial.validation.decisionReady).toBe(false);
  expect(partial.validation.passed + partial.validation.failed).toBe(100);
});
