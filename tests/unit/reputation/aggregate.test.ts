import { expect, it } from "vitest";
import { fixturePrediction, fixtureEvaluationResult } from "../../fixtures/contracts";
import { aggregateAgentReputation } from "@/modules/ai/reputation/aggregate";
const identity = { ...fixturePrediction.agent, provenance: "LIVE" as const };
const prediction = { ...fixturePrediction, agent: identity, provenance: "LIVE" as const };
const evaluation = { ...fixtureEvaluationResult, identitySnapshot: identity, provenance: "LIVE" as const };

it("counts each committed forecast once, including pending forecasts without attempts", () => {
  const result = aggregateAgentReputation(identity, [prediction, prediction, { ...prediction, predictionId: "pending" }], [evaluation, { ...evaluation, evaluationId: "retry" }]);
  expect(result).toMatchObject({ counts: { totalCommitted: 2, evaluated: 1, pending: 1 }, averageBrierScore: "0.06250000", coverage: 0.5 });
});
it("returns no score for an empty sample and preserves unavailable coverage", () => {
  expect(aggregateAgentReputation(identity, [prediction], []).averageBrierScore).toBeNull();
  expect(aggregateAgentReputation(identity, [], []).averageBrierScore).toBeNull();
  const result = aggregateAgentReputation(identity, [prediction], [{ ...evaluation, status: "OUTCOME_UNAVAILABLE", brierScore: null }]);
  expect(result).toMatchObject({ counts: { unavailable: 1, pending: 0 }, averageBrierScore: null, coverage: 0 });
});
it("isolates identity versions/signers and rejects conflicting committed payloads", () => {
  const other = { ...identity, version: "2" };
  expect(aggregateAgentReputation(identity, [prediction], [{ ...evaluation, identitySnapshot: other }]).counts.evaluated).toBe(0);
  expect(aggregateAgentReputation(other, [prediction], [evaluation]).counts.totalCommitted).toBe(0);
  expect(() => aggregateAgentReputation(identity, [prediction, { ...prediction, pBps: 1 }], [])).toThrow("Conflicting");
});
it("retains the first successful score across later failures and input ordering", () => {
  const failure = { ...evaluation, evaluationId: "failure", evaluatedAt: "2026-12-05T10:37:00.000Z", status: "INVALID" as const, brierScore: null };
  const later = { ...evaluation, evaluationId: "later", evaluatedAt: "2026-12-05T10:38:00.000Z", brierScore: "1" };
  expect(aggregateAgentReputation(identity, [prediction], [later, failure, evaluation]).averageBrierScore).toBe("0.06250000");
});
it("rejects impossible or missing scored values", () => {
  expect(() => aggregateAgentReputation(identity, [prediction], [{ ...evaluation, brierScore: "1.1" }])).toThrow("Invalid evaluated");
  expect(() => aggregateAgentReputation(identity, [prediction], [{ ...evaluation, brierScore: null }])).toThrow("Invalid evaluated");
});
