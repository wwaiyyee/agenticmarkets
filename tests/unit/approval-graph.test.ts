import { expect, it, vi } from "vitest";
import { runApprovalGraph, type ApprovalDependencies } from "@/modules/ai/agents/approval-graph";
import { flowFixture, FLOW_NOW } from "./investigation-flow-fixture";
import { fixtureCommitmentReceipt, fixtureExecutionReceipt } from "../fixtures/contracts";
import { unconfiguredENSService, unconfiguredWeb3Service } from "@/lib/services";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { Continuation } from "@/lib/investigation-review-schema";
function setup() {
  const record = flowFixture();
  const save = vi.fn<(state: Continuation) => Promise<void>>(async () => undefined);
  const execute = vi.fn(async () => ({ ...fixtureExecutionReceipt, status: "CONFIRMED" as const, verified: true, provenance: "LIVE" as const }));
  const deps: ApprovalDependencies = { sleep: async () => undefined, now: () => FLOW_NOW, executionEnabled: true, autonomousEnabled: true, route: () => "0.0.19264", save, progress: vi.fn(async () => undefined),
    ens: { ...unconfiguredENSService, verifySignature: vi.fn(async () => true) }, verifyForecast: vi.fn(async () => true), prepareUserSwap: vi.fn(async () => []),
    web3: { ...unconfiguredWeb3Service, recordDecision: vi.fn(async () => ({ ...fixtureCommitmentReceipt, eventId: `decision-finalized:${record.investigationId}`, eventType: "DECISION_FINALIZED" as const, state: "VERIFIED" as const, provenance: "LIVE" as const })), executeAgentSwap: execute } };
  return { record, deps, save, execute };
}
it("persists the server-issued intent before guarded execution and records the matching audit", async () => {
  const { record, deps, save, execute } = setup();
  const result = await runApprovalGraph(record, deps);
  expect(result.status).toBe("CONFIRMED");
  expect(result.decision?.decision).toBe("APPROVE");
  expect(result.intent?.actor).toBe("0.0.2");
  expect(execute).toHaveBeenCalledOnce();
  const reservation = save.mock.calls.findIndex(([value]) => Boolean((value as unknown as { intent?: unknown }).intent));
  expect(save.mock.invocationCallOrder[reservation]).toBeLessThan(execute.mock.invocationCallOrder[0]);
});
it("finishes a user decline or review-only approval without submitting a swap", async () => {
  const { record, deps, execute } = setup();
  record.review = { ...record.review!, decision: "DECLINE", authorizeAudit: false, authorizeExecution: false };
  expect((await runApprovalGraph(record, deps)).status).toBe("DECLINED");
  record.review.decision = "APPROVE";
  expect((await runApprovalGraph(record, deps)).status).toBe("REVIEWED");
  expect(execute).not.toHaveBeenCalled();
  expect(deps.web3.recordDecision).not.toHaveBeenCalled();
});
it("withholds execution for stale quotes, wrong findings, missing proof and failed policy", async () => {
  const { record, deps, execute } = setup();
  record.result!.analysis.marketReport.reasoning = "changed after signature";
  record.result!.analysis.policy.analysisRecommendation = "REJECT";
  record.review!.resultDigest = sha256Hex(canonicalizeJson(record.result));
  deps.verifyForecast = async () => false;
  deps.now = () => FLOW_NOW + 60000;
  const result = await runApprovalGraph(record, deps);
  expect(result.status).toBe("INELIGIBLE");
  expect(result.reasons.join(" ")).toMatch(/expired/);
  expect(result.reasons.join(" ")).toContain("market report identity/signature");
  expect(result.reasons.join(" ")).toContain("original signed forecast");
  expect(execute).not.toHaveBeenCalled();
});
it("does not execute on pending/failed audit publication and rejects changed reviewed output", async () => {
  const { record, deps, execute } = setup();
  deps.web3.recordDecision = async () => { throw new Error("test-only pending mirror"); };
  expect((await runApprovalGraph(record, deps)).status).toBe("INELIGIBLE");
  expect(execute).not.toHaveBeenCalled();
  record.review!.resultDigest = "b".repeat(64);
  await expect(runApprovalGraph(record, deps)).rejects.toThrow("binding mismatch");
});
it("treats economics as not applicable only when no fee is charged; FAIL and UNAVAILABLE still block", async () => {
  const { record, deps, execute } = setup();
  record.result!.trade.economicDecision = "NOT_APPLICABLE";
  record.result!.trade.economicReasons = ["No AURA service fee is charged."];
  record.review!.resultDigest = sha256Hex(canonicalizeJson(record.result));
  expect((await runApprovalGraph(record, deps)).decision?.decision).toBe("APPROVE");
  for (const decision of ["FAIL", "UNAVAILABLE"] as const) {
    const blocked = setup();
    blocked.record.result!.trade.economicDecision = decision;
    blocked.record.result!.trade.economicReasons = ["Fee benefit not shown."];
    blocked.record.review!.resultDigest = sha256Hex(canonicalizeJson(blocked.record.result));
    const result = await runApprovalGraph(blocked.record, blocked.deps);
    expect(result.status).toBe("INELIGIBLE");
    expect(result.reasons).toContain("Fee benefit not shown.");
    expect(blocked.execute).not.toHaveBeenCalled();
  }
  expect(execute).toHaveBeenCalledOnce();
});
it("testnet demo override executes a REVIEW verdict only when flagged, records it, and never overrides REJECT or hard checks", async () => {
  const review = (mutate: (record: ReturnType<typeof setup>["record"]) => void, override = true) => {
    const s = setup();
    s.deps.demoReviewOverride = override;
    s.record.result!.analysis.policy.analysisRecommendation = "REVIEW";
    s.record.result!.analysis.policy.reasons = ["Unresolved red-team challenge (HIGH): HTS keys unverified"];
    mutate(s.record);
    s.record.review!.resultDigest = sha256Hex(canonicalizeJson(s.record.result));
    return s;
  };
  const applied = review(() => undefined);
  const result = await runApprovalGraph(applied.record, applied.deps);
  expect(result.status).toBe("CONFIRMED");
  expect(result.decision?.decision).toBe("APPROVE");
  expect(result.decision?.policyVersion).toMatch(/\+testnet-demo-override$/);
  expect(result.decision?.reasons[0]).toMatch(/^TESTNET DEMO OVERRIDE/);
  expect(result.decision?.reasons).toContain("Overridden: Unresolved red-team challenge (HIGH): HTS keys unverified");
  expect(result.intent?.policyVersion).toMatch(/\+testnet-demo-override$/);
  expect(applied.deps.web3.recordDecision).toHaveBeenCalledWith(expect.objectContaining({ policyVersion: expect.stringMatching(/override/) }));
  expect(applied.execute).toHaveBeenCalledOnce();

  const off = review(() => undefined, false);
  expect((await runApprovalGraph(off.record, off.deps)).status).toBe("INELIGIBLE");
  const rejected = review(record => { record.result!.analysis.policy.analysisRecommendation = "REJECT"; });
  expect((await runApprovalGraph(rejected.record, rejected.deps)).decision?.decision).toBe("REJECT");
  const hard = review(() => undefined);
  hard.deps.verifyForecast = async () => false;
  const blocked = await runApprovalGraph(hard.record, hard.deps);
  expect(blocked.status).toBe("INELIGIBLE");
  expect(blocked.decision?.decision).toBe("REVIEW");
  expect(blocked.reasons.join(" ")).toMatch(/Not applied: other checks failed/);
  for (const s of [off, rejected, hard]) expect(s.execute).not.toHaveBeenCalled();
});
it("re-checks a submitted HCS decision while the mirror indexes it, then executes; gives up after bounded checks", async () => {
  const { record, deps, execute } = setup();
  const verified = await deps.web3.recordDecision({} as never);
  let calls = 0;
  deps.web3.recordDecision = vi.fn(async () => { if (++calls < 3) throw new Error("test-only mirror lag"); return verified; });
  expect((await runApprovalGraph(record, deps)).status).toBe("CONFIRMED");
  expect(deps.web3.recordDecision).toHaveBeenCalledTimes(3);
  expect(execute).toHaveBeenCalledOnce();
  const never = setup();
  never.deps.web3.recordDecision = vi.fn(async () => { throw new Error("test-only pending"); });
  expect((await runApprovalGraph(never.record, never.deps)).status).toBe("INELIGIBLE");
  expect(never.deps.web3.recordDecision).toHaveBeenCalledTimes(4);
  expect(never.execute).not.toHaveBeenCalled();
});
