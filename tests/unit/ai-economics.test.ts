import { describe, expect, it } from "vitest";
import { assessEconomics, type EconomicEvidence } from "@/modules/ai/economics/gate";
const now = Date.parse("2026-12-06T00:00:00Z"), at = new Date(now).toISOString();
function evidence(): EconomicEvidence {
  const q = { chainId: 296 as const, tokenIn: "HBAR" as const, tokenOut: "0.0.429274" as const, amountInTinybar: "100000000000" as const, amountOutRawNetOfTokenFees: "1000000", networkFeesTinybar: "1000", actor: "0.0.123", source: "test-only quote", evidenceRef: "test quote", feeEvidenceRef: "test fees", snapshotId: "same-test-snapshot", observedAt: at, expiresAt: new Date(now + 30000).toISOString(), feeBasis: "LIVE_ESTIMATE" as const };
  return { comparisonId: "test-run", baselineMethod: "predefined direct route", baseline: q, optimized: { ...q, amountOutRawNetOfTokenFees: "1000007" },
    valuation: { tinybarPerUsdcRawNumerator: "100000000", denominator: "1", source: "test valuation", evidenceRef: "test rate", observedAt: at },
    operations: { comparisonId: "test-run", complete: true, conversionEvidenceRef: "test conversion", records: (["inference", "api", "blockchain", "infrastructure", "other"] as const).map(category => ({ category, amountTinybar: "10000000", evidenceRef: `test-${category}`, observedAt: at, basis: "METERED" as const })) },
    redTeam: { comparisonId: "test-run", observedAt: at, passed: true, evidenceRefs: ["test redteam"] }, simulation: { comparisonId: "test-run", observedAt: at, passed: true, evaluated: 100, missing: 0, evidenceRefs: ["test scenarios"] } };
}
describe("strict user and service economic eligibility", () => {
  it("passes only when user surplus, service margin and both risk gates pass", () => { const r = assessEconomics(evidence(), now); expect(r.decision).toBe("PASS"); expect(r.executionEligible).toBe(false); expect(r.metrics?.userBenefitAfterServiceFeeNumerator).toBe("200000000"); });
  it.each(["1000000", "1000004", "1000005"])("fails no improvement, insufficient improvement and break-even: %s", amount => { const e = evidence(); e.optimized!.amountOutRawNetOfTokenFees = amount; expect(assessEconomics(e, now).decision).toBe("FAIL"); });
  it("deducts extra optimized-route network cost, and does not charge baseline fees twice", () => { const e = evidence(); e.optimized!.networkFeesTinybar = "200001000"; expect(assessEconomics(e, now).decision).toBe("FAIL"); });
  it("fails service break-even and incomplete/missing cost coverage", () => { const e = evidence(); e.operations!.records[0].amountTinybar = "460000000"; expect(assessEconomics(e, now).decision).toBe("FAIL"); delete e.operations; expect(assessEconomics(e, now).decision).toBe("FAIL"); });
  it("fails either risk assessment and non-comparable or expired quotes", () => { for (const key of ["redTeam", "simulation"] as const) { const e = evidence(); e[key]!.passed = false; expect(assessEconomics(e, now).decision).toBe("FAIL"); } const e = evidence(); e.optimized!.snapshotId = "different"; expect(assessEconomics(e, now).decision).toBe("FAIL"); e.optimized!.snapshotId = e.baseline!.snapshotId; expect(assessEconomics(e, now + 30001).decision).toBe("FAIL"); });
  it("never assumes absent quotes or costs are zero", () => { const r = assessEconomics({ comparisonId: "run", baselineMethod: "direct standard swap" }, now); expect(r.decision).toBe("FAIL"); expect(r.metrics).toBeUndefined(); expect(r.checks).toHaveLength(4); });
});
