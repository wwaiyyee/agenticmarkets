import { expect, it, vi } from "vitest";
import { fixturePrediction, fixtureVerificationResult } from "../../fixtures/contracts";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { evaluatePrediction, EvaluationUnavailableError, type EvaluationDependencies } from "@/modules/ai/reputation/evaluation-engine";

const prediction = { ...fixturePrediction, provenance: "LIVE" as const, agent: { ...fixturePrediction.agent, provenance: "LIVE" as const } };
function setup() {
  const signed = { ...fixtureVerificationResult.revealedPayload!, prediction, predictionHash: sha256Hex(canonicalizeJson(prediction)) };
  const proof = { ...fixtureVerificationResult, provenance: "LIVE" as const, revealedPayload: signed, signatureValid: null, finalStatus: "PENDING" as const, commitmentReceipt: { ...fixtureVerificationResult.commitmentReceipt, provenance: "LIVE" as const } };
  const deps: EvaluationDependencies = {
    now: () => Date.parse(prediction.observationEnd) + 1000,
    web3Service: { revealPrediction: vi.fn(async () => proof) },
    ensService: { resolveAgentAt: vi.fn(async () => prediction.agent) },
    verifyOriginalPrediction: vi.fn(async () => true),
    priceObserver: vi.fn(async () => ({ priceUsd: "3200", observedAt: prediction.observationEnd, source: prediction.source, network: prediction.network, pair: prediction.pair, samplingRule: prediction.samplingRule, evidence: { sourceId: prediction.source, observedAt: prediction.observationEnd, payloadDigest: "b".repeat(64), evidenceType: "HISTORICAL_CLOSE", status: "VERIFIED" as const } })),
  };
  return { deps, proof };
}
it("scores only after original-payload and exact historical identity verification", async () => {
  const { deps } = setup();
  const result = await evaluatePrediction(prediction.predictionId, deps);
  expect(result).toMatchObject({ status: "EVALUATED", brierScore: "0.06250000", coverage: { evaluated: 1 } });
  expect(deps.verifyOriginalPrediction).toHaveBeenCalledOnce();
  expect(deps.ensService!.resolveAgentAt).toHaveBeenCalledWith(prediction.agent.ensName, prediction.agent.resolvedAtBlock);
});
it("withholds scores for missing original verifier, outage and changed canonical block", async () => {
  const { deps } = setup();
  await expect(evaluatePrediction(prediction.predictionId, { ...deps, verifyOriginalPrediction: undefined })).rejects.toBeInstanceOf(EvaluationUnavailableError);
  await expect(evaluatePrediction(prediction.predictionId, { ...deps, ensService: { resolveAgentAt: async () => { throw new Error("secret"); } } })).rejects.toThrow("requires verified");
  const result = await evaluatePrediction(prediction.predictionId, { ...deps, ensService: { resolveAgentAt: async () => ({ ...prediction.agent, blockHash: `0x${"f".repeat(64)}` }) } });
  expect(result).toMatchObject({ status: "INVALID", brierScore: null });
  expect(deps.priceObserver).not.toHaveBeenCalled();
});
it("does not score a modified forecast or invalid original signature", async () => {
  const { deps, proof } = setup();
  const result = await evaluatePrediction(prediction.predictionId, { ...deps, web3Service: { revealPrediction: async () => ({ ...proof, revealedPayload: { ...proof.revealedPayload, prediction: { ...prediction, pBps: 1 } } }) } });
  expect(result.status).toBe("INVALID");
  expect((await evaluatePrediction(prediction.predictionId, { ...deps, verifyOriginalPrediction: async () => false })).brierScore).toBeNull();
  expect(deps.priceObserver).not.toHaveBeenCalled();
});
it("rejects non-live/mismatched proof and future evaluation without fabricated result", async () => {
  const { deps, proof } = setup();
  await expect(evaluatePrediction("other", deps)).rejects.toBeInstanceOf(EvaluationUnavailableError);
  await expect(evaluatePrediction(prediction.predictionId, { ...deps, now: () => 0 })).rejects.toBeInstanceOf(EvaluationUnavailableError);
  await expect(evaluatePrediction(prediction.predictionId, { ...deps, web3Service: { revealPrediction: async () => ({ ...proof, provenance: "TEST_FIXTURE" }) } })).rejects.toBeInstanceOf(EvaluationUnavailableError);
});
it("records unavailable outcome without publishing or inventing a score", async () => {
  const { deps } = setup();
  const result = await evaluatePrediction(prediction.predictionId, { ...deps, priceObserver: async () => null });
  expect(result).toMatchObject({ status: "OUTCOME_UNAVAILABLE", brierScore: null, coverage: { unavailable: 1, evaluated: 0 } });
});
