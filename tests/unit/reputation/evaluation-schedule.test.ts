import { beforeEach, expect, it, vi } from "vitest";
import { fixtureSignedPrediction, fixtureCommitmentReceipt } from "../../fixtures/contracts";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
vi.mock("workflow/api", () => ({ start: vi.fn() }));
vi.mock("workflow/errors", () => ({ HookConflictError: { is: (error: unknown) => error === "test-only-conflict" } }));
vi.mock("@/workflows/evaluate-prediction", () => ({ evaluatePredictionWorkflow: vi.fn() }));
vi.mock("@/lib/mongodb", () => ({ COLLECTIONS: { evaluationSchedules: "evaluation_schedules", investigations: "investigations" }, getCollection: vi.fn() }));
import { start } from "workflow/api";
import { getCollection } from "@/lib/mongodb";
import { scheduleEvaluation, dispatchEvaluation, reconcileEvaluationSchedules, recordBlockedEvaluation, type EvaluationScheduleRecord } from "@/workflows/steps/schedule-evaluation";

const signed = { ...fixtureSignedPrediction, prediction: { ...fixtureSignedPrediction.prediction, provenance: "LIVE" as const, agent: { ...fixtureSignedPrediction.prediction.agent, provenance: "LIVE" as const } } };
const receipt = { ...fixtureCommitmentReceipt, provenance: "LIVE" as const };
let rows: Map<string, EvaluationScheduleRecord>;
beforeEach(() => {
  rows = new Map();
  vi.mocked(start).mockReset().mockResolvedValue({ runId: "test-only" } as Awaited<ReturnType<typeof start>>);
  const collection = {
    updateOne: vi.fn(async (filter: { scheduleId: string; status?: string | { $ne: string } }, update: { $setOnInsert?: EvaluationScheduleRecord; $set?: Partial<EvaluationScheduleRecord> }) => {
      if (!rows.has(filter.scheduleId) && update.$setOnInsert) rows.set(filter.scheduleId, structuredClone(update.$setOnInsert));
      const row = rows.get(filter.scheduleId);
      const matches = !filter.status || (typeof filter.status === "string" ? row?.status === filter.status : row?.status !== filter.status.$ne);
      if (row && matches && update.$set) Object.assign(row, update.$set);
      return { acknowledged: true };
    }),
    findOne: vi.fn(async (filter: { scheduleId: string }) => rows.get(filter.scheduleId) ?? null),
    find: vi.fn(() => ({ limit: () => ({ toArray: async () => [...rows.values()].filter(row => row.status === "PENDING") }) })),
  };
  vi.mocked(getCollection).mockResolvedValue(collection as unknown as Awaited<ReturnType<typeof getCollection>>);
});
it("schedules only an opaque ID with stable admission token, preserving original private terms", async () => {
  const ids = await Promise.all([scheduleEvaluation(signed, receipt), scheduleEvaluation(signed, receipt)]);
  expect(new Set(ids).size).toBe(1);
  expect(rows.size).toBe(1);
  expect(rows.get(ids[0])?.predictionDigest).toBe(sha256Hex(canonicalizeJson(signed)));
  for (const call of vi.mocked(start).mock.calls) expect(call.slice(1)).toEqual([[ids[0]], { hook: { token: `prediction-evaluation:${ids[0]}`, minRetention: "30 days" } }]);
  expect(JSON.stringify(vi.mocked(start).mock.calls)).not.toContain(signed.signature);
  await expect(scheduleEvaluation({ ...signed, nonce: "2" }, receipt)).rejects.toThrow("Conflicting");
});
it("preserves PENDING after admission uncertainty and reconciles the same ID", async () => {
  vi.mocked(start).mockRejectedValueOnce(new Error("queue admission uncertain"));
  const id = await scheduleEvaluation(signed, receipt);
  expect(rows.get(id)?.status).toBe("PENDING");
  expect(await reconcileEvaluationSchedules()).toBe(1);
  expect(rows.get(id)?.status).toBe("SCHEDULED");
  expect(vi.mocked(start).mock.calls[0][1]).toEqual(vi.mocked(start).mock.calls[1][1]);
});
it("treats existing hook ownership as admitted and rejects invalid/non-live references", async () => {
  vi.mocked(start).mockRejectedValueOnce("test-only-conflict");
  const id = await scheduleEvaluation(signed, receipt);
  expect(rows.get(id)?.status).toBe("SCHEDULED");
  await expect(dispatchEvaluation("not-an-id")).rejects.toThrow();
  await expect(scheduleEvaluation(fixtureSignedPrediction, receipt)).rejects.toThrow("Verified live commitment required");
  await expect(scheduleEvaluation(signed, { ...receipt, state: "SUBMITTED" })).rejects.toThrow("Verified live commitment required");
});

it("marks a due evaluation BLOCKED and shows the reason on the owner's investigation, never a score", async () => {
  const id = await scheduleEvaluation(signed, receipt);
  const schedules = await getCollection("evaluation_schedules" as never);
  const investigations = { updateOne: vi.fn(async () => ({ acknowledged: true })) };
  vi.mocked(getCollection).mockImplementation(async name => (name === "investigations" ? investigations : schedules) as unknown as Awaited<ReturnType<typeof getCollection>>);
  await recordBlockedEvaluation(id, "No approved price source.", () => Date.parse("2026-12-06T12:00:00.000Z"));
  expect(rows.get(id)).toMatchObject({ status: "BLOCKED" });
  const [filter, update] = investigations.updateOne.mock.calls[0] as unknown as [Record<string, string>, { $set: Record<string, { status: string; detail: string }> }];
  expect(filter).toEqual({ kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: signed.prediction.investigationId });
  expect(update.$set["progress.evaluation"]).toMatchObject({ status: "WAITING", updatedAt: "2026-12-06T12:00:00.000Z", detail: "Observation window ended. No approved price source. The committed forecast is unchanged." });
  expect(JSON.stringify(update)).not.toContain(signed.signature);
});
