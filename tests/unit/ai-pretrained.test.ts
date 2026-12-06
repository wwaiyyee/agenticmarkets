import { createHash } from "node:crypto";
import { canonicalizeJson } from "@/shared/canonical";
import { describe, expect, it } from "vitest";
import { createPretrainedMarketAdapter, PretrainedManifestSchema } from "@/modules/ai/models/pretrained-market";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { ANALYSIS_NOW, stressFixture } from "../fixtures/ai-analysis";

const artifact = new Uint8Array([1, 2, 3]); // Test-only bytes, not a runtime model.
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const manifest = {
  modelId: "test-only", version: "test-1", artifactSha256: hash(artifact), featureVersion: "returns-20/v1", target: "price-in-range",
  sampleIntervalSeconds: 60, chainId: 296, tokenAddress: "0.0.123", horizonSeconds: 1800, lowerRatio: .95, upperRatio: 1.05,
  trainedThrough: "2026-01-01T00:00:00Z", evaluation: { datasetSha256: "c".repeat(64), start: "2026-02-01T00:00:00Z", end: "2026-03-01T00:00:00Z", sampleCount: 100, brier: .1, baselineBrier: .2 },
};
function adapter(output: unknown = { probability: .7 }) {
  return createPretrainedMarketAdapter({ manifest, artifact, approvedManifestSha256: hash(canonicalizeJson(PretrainedManifestSchema.parse(manifest))),
    infer: async (_artifact, features) => { expect(features).toHaveLength(20); expect(features.every(Number.isFinite)).toBe(true); return output; } });
}
describe("pretrained inference boundary", () => {
  it("binds reviewed artifact, domain, held-out evaluation and bounded prediction", async () => {
    const prediction = await adapter().predict(stressFixture().observations!.market!, new AbortController().signal);
    expect(prediction).toMatchObject({ probabilityBps: 7000, modelId: "test-only", baselinePriceUsd: 2, lowerPriceUsd: 1.9, upperPriceUsd: 2.1 });
  });
  it("rejects changed artifacts, unapproved manifests, nonfinite output and wrong domains", async () => {
    expect(() => createPretrainedMarketAdapter({ manifest, artifact: new Uint8Array([4]), approvedManifestSha256: hash(canonicalizeJson(manifest)), infer: async () => ({ probability: .5 }) })).toThrow();
    expect(() => createPretrainedMarketAdapter({ manifest, artifact, approvedManifestSha256: "0".repeat(64), infer: async () => ({ probability: .5 }) })).toThrow("not approved");
    await expect(adapter({ probability: NaN }).predict(stressFixture().observations!.market!, new AbortController().signal)).rejects.toThrow();
    await expect(adapter().predict({ ...stressFixture().observations!.market!, tokenAddress: "0.0.999" }, new AbortController().signal)).rejects.toThrow("domain mismatch");
    expect(PretrainedManifestSchema.safeParse({ ...manifest, evaluation: { ...manifest.evaluation, brier: .3 } }).success).toBe(false);
  });
  it("keeps absent or failed learned inference explicit without manufacturing model predictions", async () => {
    const state = stressFixture();
    const result = await runInvestigation(state.tokenSymbol, state.tokenAddress, 296, { now: () => ANALYSIS_NOW, loadObservations: async () => state.observations });
    expect(result.learnedPrediction).toBeUndefined();
    const learned = await runInvestigation(state.tokenSymbol, state.tokenAddress, 296, { now: () => ANALYSIS_NOW, loadObservations: async () => state.observations, marketPredictor: adapter() });
    expect(learned.learnedPrediction?.probabilityBps).toBe(7000);
    expect(learned.marketReport?.reasoning).toContain("reported by the forecast commitment stage");
    const failed = await runInvestigation(state.tokenSymbol, state.tokenAddress, 296, { now: () => ANALYSIS_NOW,
      loadObservations: async () => state.observations, marketPredictor: adapter({ probability: 5 }) });
    expect(failed.errors).toContain("Pretrained inference unavailable; technical baseline retained");
    expect(failed.marketReport?.status).toBe("AVAILABLE");
    expect(failed.learnedPrediction).toBeUndefined();
    expect(failed.policy.executionEligible).toBe(false);
  });
});
