import { describe, expect, it, vi } from "vitest";
import { fixturePrediction } from "../../fixtures/contracts";
import { evaluateOutcome, observeOutcome, type PriceObservation } from "@/modules/ai/reputation/outcome-observation";
import type { Prediction } from "@/shared/types";
import { ObservedOutcomeSchema } from "@/shared/schemas";

const prediction: Prediction = { ...fixturePrediction, provenance: "LIVE", agent: { ...fixturePrediction.agent, provenance: "LIVE" } };
const observation: PriceObservation = { priceUsd: "3200.5", observedAt: prediction.observationEnd, source: prediction.source, network: prediction.network, pair: prediction.pair, samplingRule: prediction.samplingRule, evidence: { sourceId: prediction.source, observedAt: prediction.observationEnd, payloadDigest: "a".repeat(64), evidenceType: "HISTORICAL_CLOSE", status: "VERIFIED" } };
const now = () => Date.parse(prediction.observationEnd) + 1000;

describe("committed outcome observation", () => {
  it("retains exact boundary precision beyond floating-point integers", () => {
    expect(evaluateOutcome("9007199254740993.0000000001", "1", "9007199254740993.0000000002", "9007199254740994")).toBe(0);
    expect(evaluateOutcome("9007199254740993.0000000002", "1", "9007199254740993.0000000002", "9007199254740994")).toBe(1);
    expect(() => evaluateOutcome("NaN", "1", "1", "2")).toThrow();
    expect(() => evaluateOutcome("1", "1", "2", "1")).toThrow();
  });
  it("returns the existing shared VALID contract with source evidence", async () => {
    const result = await observeOutcome(prediction, async () => observation, now);
    expect(ObservedOutcomeSchema.parse(result)).toMatchObject({ status: "VALID", binaryOutcome: 1, observedPrice: "3200.5" });
  });
  it.each(["source", "network", "pair", "samplingRule"] as const)("rejects a mismatched %s", async field => {
    const wrong = { ...observation, [field]: field === "network" ? "hedera-testnet" : "wrong" };
    expect((await observeOutcome(prediction, async () => wrong as PriceObservation, now)).status).toBe("INVALID");
  });
  it("does not read future outcomes or unsupported sampling rules", async () => {
    const observer = vi.fn(async () => observation);
    expect((await observeOutcome(prediction, observer, () => 0)).status).toBe("UNAVAILABLE");
    expect((await observeOutcome({ ...prediction, samplingRule: "LATEST_SPOT" }, observer, now)).status).toBe("UNAVAILABLE");
    expect(observer).not.toHaveBeenCalled();
  });
  it("rejects stale, future and unverified samples", async () => {
    for (const delta of [-1000, 1000]) {
      expect((await observeOutcome(prediction, async () => ({ ...observation, observedAt: new Date(Date.parse(prediction.observationEnd) + delta).toISOString() }), now)).status).toBe("UNAVAILABLE");
    }
    expect((await observeOutcome(prediction, async () => ({ ...observation, evidence: { ...observation.evidence, status: "UNAVAILABLE", unavailableReason: "outage" } }), now)).status).toBe("UNAVAILABLE");
  });
  it("keeps outages unavailable without leaking provider error details", async () => {
    const result = await observeOutcome(prediction, async () => { throw new Error("secret-provider-token"); }, now);
    expect(result.status).toBe("UNAVAILABLE");
    expect(JSON.stringify(result)).not.toContain("secret-provider-token");
    expect(result.binaryOutcome).toBeNull();
    expect((await observeOutcome(prediction, async () => null, now)).status).toBe("UNAVAILABLE");
  });
  it("rejects non-live predictions", async () => {
    await expect(observeOutcome(fixturePrediction, async () => observation, now)).rejects.toThrow("Live prediction required");
  });
});
