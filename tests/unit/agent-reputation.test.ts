import { expect, it, vi } from "vitest";
import type { Collection, Document } from "mongodb";
import { loadAgentReputation, reputationLabel } from "@/lib/agent-reputation";
import { fixtureAgentIdentity, fixtureEvaluationResult, fixturePrediction } from "../fixtures/contracts";

const identity = { ...fixtureAgentIdentity, provenance: "LIVE" as const };
const prediction = { ...fixturePrediction, agent: identity, provenance: "LIVE" as const };
function sources(predictionRows: unknown[], evaluationRows: unknown[]) {
  const collection = (rows: unknown[]) => ({ find: vi.fn(() => ({ limit: () => ({ toArray: async () => rows }) })) }) as unknown as Collection<Document>;
  const predictions = collection(predictionRows), evaluations = collection(evaluationRows);
  return { predictions: async () => predictions, evaluations: async () => evaluations, raw: { predictions, evaluations } };
}

it("counts committed forecasts and evaluations for the identity and returns no forecast contents", async () => {
  const evaluation = { ...fixtureEvaluationResult, predictionId: prediction.predictionId, identitySnapshot: identity, status: "EVALUATED", brierScore: "0.16000000", provenance: "LIVE" };
  const s = sources([{ signedPrediction: { prediction } }, { signedPrediction: { prediction: { broken: true } } }], [evaluation, { malformed: true }]);
  const reputation = await loadAgentReputation(identity, s);
  expect(reputation).toEqual({ status: "AVAILABLE", committed: 1, evaluated: 1, pending: 0, invalid: 0, unavailable: 0, unrevealed: 0, averageBrierScore: "0.16000000", coverage: 1 });
  expect(JSON.stringify(reputation)).not.toContain(prediction.baselinePrice);
  expect(vi.mocked(s.raw.predictions.find).mock.calls[0][0]).toEqual({ agent: identity.ensName, status: { $in: ["COMMITTED", "REVEALED"] } });
  expect(reputationLabel(reputation)).toBe("1 of 1 evaluated · Brier 0.16000000 · coverage 100%");
});

it("shows an honest empty state with no committed forecasts, and UNAVAILABLE when storage fails", async () => {
  const empty = await loadAgentReputation(identity, sources([], []));
  expect(empty).toMatchObject({ status: "AVAILABLE", committed: 0, averageBrierScore: null, coverage: 0 });
  expect(reputationLabel(empty)).toBe("No committed forecasts yet");
  const failing = await loadAgentReputation(identity, { predictions: async () => { throw new Error("db down"); }, evaluations: async () => { throw new Error("db down"); } });
  expect(failing).toEqual({ status: "UNAVAILABLE" });
  expect(reputationLabel(failing)).toBe("Unavailable");
});
