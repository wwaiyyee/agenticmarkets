import { beforeEach, expect, it, vi } from "vitest";
import type { Collection, Document } from "mongodb";
import { fixtureAgentReport, fixtureEvaluationResult, fixtureSignedPrediction } from "../../fixtures/contracts";
vi.mock("@/lib/mongodb", () => ({ COLLECTIONS: {}, getCollection: vi.fn() }));
vi.mock("workflow/api", () => ({ start: vi.fn() }));
vi.mock("@/workflows/evaluate-prediction", () => ({ evaluatePredictionWorkflow: vi.fn() }));
vi.mock("@/modules/ai/forecast-signature", () => ({ verifyOriginalForecast: vi.fn(async () => true) }));
vi.mock("@/modules/ai/reputation/evaluation-engine", async importOriginal => ({
  ...await importOriginal<typeof import("@/modules/ai/reputation/evaluation-engine")>(), evaluatePrediction: vi.fn(),
}));
import { EvaluationUnavailableError, evaluatePrediction } from "@/modules/ai/reputation/evaluation-engine";
import { verifyOriginalForecast } from "@/modules/ai/forecast-signature";
import { SAUCERSWAP_CANDLE_SOURCE } from "@/modules/ai/reputation/saucerswap-price-observer";
import { runScheduledEvaluation, type RunEvaluationDeps } from "@/workflows/steps/run-evaluation";

const scheduleId = "a".repeat(64), investigationId = "b".repeat(64);
const signed = { ...fixtureSignedPrediction, prediction: { ...fixtureSignedPrediction.prediction, source: SAUCERSWAP_CANDLE_SOURCE } };
const evaluated = { ...fixtureEvaluationResult, predictionId: signed.prediction.predictionId, brierScore: "0.16000000", provenance: "LIVE" as const };
let schedule: Record<string, unknown>, investigation: Record<string, unknown>, stored: Map<string, unknown>, blocked: string[];

function collection(rows: () => Record<string, unknown> | null, set?: (fields: Record<string, unknown>) => void) {
  return { findOne: vi.fn(async () => rows()), updateOne: vi.fn(async (_filter: unknown, update: { $set: Record<string, unknown> }) => { set?.(update.$set); return { matchedCount: 1 }; }) } as unknown as Collection<Document>;
}
function deps(): RunEvaluationDeps {
  const evaluations = {
    updateOne: vi.fn(async (filter: { predictionId: string }, update: { $setOnInsert: unknown }) => { if (!stored.has(filter.predictionId)) stored.set(filter.predictionId, update.$setOnInsert); }),
    findOne: vi.fn(async (filter: { predictionId: string }) => stored.get(filter.predictionId) ?? null),
  } as unknown as Collection<Document>;
  return {
    schedules: async () => collection(() => schedule, fields => Object.assign(schedule, fields)),
    investigations: async () => collection(() => investigation, fields => Object.assign(investigation, fields)),
    evaluations: async () => evaluations,
    web3Service: { revealPrediction: vi.fn() }, ensService: { resolveAgentAt: vi.fn() }, priceObserver: vi.fn(),
    block: async (_id, reason) => { blocked.push(reason); }, now: () => Date.parse("2026-12-06T11:00:00Z"),
  };
}
beforeEach(() => {
  schedule = { scheduleId, predictionId: signed.prediction.predictionId, investigationId, predictionDigest: "c".repeat(64), observationEnd: "2026-12-06T10:30:00.000Z", scheduledAt: "2026-12-06T10:00:00.000Z", status: "SCHEDULED" };
  investigation = { investigationId, privateForecast: { originalReport: fixtureAgentReport, signedPrediction: signed } };
  stored = new Map(); blocked = [];
  vi.mocked(evaluatePrediction).mockReset().mockResolvedValue(evaluated);
});

it("verifies against the stored original report, saves one immutable score and shows it on the request", async () => {
  const d = deps();
  expect(await runScheduledEvaluation(scheduleId, d)).toBe("DONE");
  const call = vi.mocked(evaluatePrediction).mock.calls[0];
  expect(call[0]).toBe(signed.prediction.predictionId);
  await call[1].verifyOriginalPrediction!(signed, {} as never);
  expect(verifyOriginalForecast).toHaveBeenCalledWith(signed, fixtureAgentReport, d.ensService);
  expect(stored.get(signed.prediction.predictionId)).toEqual(evaluated);
  expect(schedule).toMatchObject({ status: "COMPLETED", evaluationId: evaluated.evaluationId });
  expect(investigation["progress.evaluation"]).toMatchObject({ status: "SUCCEEDED", detail: expect.stringContaining("Brier 0.16000000") });
  // A second attempt is a no-op once completed.
  expect(await runScheduledEvaluation(scheduleId, d)).toBe("DONE");
  expect(evaluatePrediction).toHaveBeenCalledOnce();
});

it("retries a missing outcome price or proof, then blocks on the final attempt without saving a score", async () => {
  vi.mocked(evaluatePrediction).mockResolvedValue({ ...evaluated, status: "OUTCOME_UNAVAILABLE", brierScore: null });
  expect(await runScheduledEvaluation(scheduleId, deps())).toBe("RETRY");
  expect(await runScheduledEvaluation(scheduleId, deps(), true)).toBe("DONE");
  expect(blocked).toEqual(["No end-of-window price was available from the committed source."]);
  vi.mocked(evaluatePrediction).mockRejectedValue(new EvaluationUnavailableError());
  expect(await runScheduledEvaluation(scheduleId, deps())).toBe("RETRY");
  expect(await runScheduledEvaluation(scheduleId, deps(), true)).toBe("DONE");
  expect(blocked[1]).toMatch(/commitment proof or historical ENS identity/);
  expect(stored.size).toBe(0);
  expect(schedule.status).toBe("SCHEDULED");
});

it("records INVALID proofs as failed, and blocks unknown sources or a missing original forecast", async () => {
  vi.mocked(evaluatePrediction).mockResolvedValue({ ...evaluated, status: "INVALID", brierScore: null });
  await runScheduledEvaluation(scheduleId, deps());
  expect(investigation["progress.evaluation"]).toMatchObject({ status: "FAILED", detail: expect.stringContaining("INVALID") });
  schedule.status = "SCHEDULED"; stored.clear(); vi.mocked(evaluatePrediction).mockClear();
  investigation.privateForecast = { originalReport: fixtureAgentReport, signedPrediction: fixtureSignedPrediction };
  await runScheduledEvaluation(scheduleId, deps());
  expect(blocked.at(-1)).toMatch(/No approved outcome price source/);
  delete investigation.privateForecast;
  await runScheduledEvaluation(scheduleId, deps());
  expect(blocked.at(-1)).toMatch(/original signed forecast could not be loaded/);
  expect(evaluatePrediction).not.toHaveBeenCalled();
});
