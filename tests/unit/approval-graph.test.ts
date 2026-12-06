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
  const deps: ApprovalDependencies = { now: () => FLOW_NOW, executionEnabled: true, autonomousEnabled: true, route: () => "0.0.19264", save, progress: vi.fn(async () => undefined),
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
