import "server-only";
import { z } from "zod";
import { MongoServerError } from "mongodb";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { CommitmentReceiptSchema, Sha256HexSchema, SignedPredictionSchema, UtcIsoTimestampSchema } from "@/shared/schemas";
import type { CommitmentReceipt, SignedPrediction } from "@/shared/types";

export const EvaluationScheduleSchema = z.object({
  scheduleId: Sha256HexSchema,
  predictionId: z.string().min(1),
  investigationId: z.string().min(1),
  predictionDigest: Sha256HexSchema,
  observationEnd: UtcIsoTimestampSchema,
  scheduledAt: UtcIsoTimestampSchema,
  status: z.enum(["PENDING", "SCHEDULED", "COMPLETED", "BLOCKED"]),
});
export type EvaluationScheduleRecord = z.infer<typeof EvaluationScheduleSchema>;

export async function dispatchEvaluation(scheduleId: string): Promise<void> {
  const { start } = await import("workflow/api");
  const { HookConflictError } = await import("workflow/errors");
  const { evaluatePredictionWorkflow } = await import("@/workflows/evaluate-prediction");
  try {
    await start(evaluatePredictionWorkflow, [Sha256HexSchema.parse(scheduleId)], { hook: { token: `prediction-evaluation:${scheduleId}`, minRetention: "30 days" } });
  } catch (error) {
    if (!HookConflictError.is(error)) throw error;
  }
}

/** Call only after the stored original commitment has been verified; no private payload enters Workflow. */
export async function scheduleEvaluation(value: SignedPrediction, receiptValue: CommitmentReceipt): Promise<string> {
  const signed = SignedPredictionSchema.parse(value), receipt = CommitmentReceiptSchema.parse(receiptValue);
  if (signed.prediction.provenance !== "LIVE" || receipt.provenance !== "LIVE" || receipt.state !== "VERIFIED" || receipt.eventType !== "PREDICTION_COMMITTED") throw new Error("Verified live commitment required");
  const prediction = signed.prediction;
  const scheduleId = sha256Hex(`prediction-evaluation:${prediction.predictionId}`);
  const schedule = EvaluationScheduleSchema.parse({ scheduleId, predictionId: prediction.predictionId, investigationId: prediction.investigationId, predictionDigest: sha256Hex(canonicalizeJson(signed)), observationEnd: prediction.observationEnd, scheduledAt: new Date().toISOString(), status: "PENDING" });
  const collection = await getCollection(COLLECTIONS.evaluationSchedules);
  try { await collection.updateOne({ scheduleId }, { $setOnInsert: schedule }, { upsert: true }); }
  catch (error) { if (!(error instanceof MongoServerError && error.code === 11000)) throw error; }
  const stored = EvaluationScheduleSchema.parse(await collection.findOne({ scheduleId }));
  if (stored.predictionDigest !== schedule.predictionDigest || stored.predictionId !== schedule.predictionId || stored.investigationId !== schedule.investigationId || stored.observationEnd !== schedule.observationEnd) throw new Error("Conflicting evaluation schedule");
  if (stored.status === "PENDING") {
    try {
      await dispatchEvaluation(scheduleId);
      await collection.updateOne({ scheduleId, status: "PENDING" }, { $set: { status: "SCHEDULED" } });
    } catch { /* Admission may have succeeded. Retain original ID for hook-deduplicated reconciliation. */ }
  }
  return scheduleId;
}

/** A bounded repair pass; wiring a protected durable trigger remains an explicit integration gate. */
export async function reconcileEvaluationSchedules(): Promise<number> {
  const collection = await getCollection(COLLECTIONS.evaluationSchedules);
  const pending = await collection.find({ status: "PENDING" }).limit(100).toArray();
  let dispatched = 0;
  for (const row of pending) {
    const parsed = EvaluationScheduleSchema.safeParse(row);
    if (!parsed.success) continue;
    try {
      await dispatchEvaluation(parsed.data.scheduleId);
      await collection.updateOne({ scheduleId: parsed.data.scheduleId, status: "PENDING" }, { $set: { status: "SCHEDULED" } });
      dispatched++;
    } catch { /* Leave pending; no new logical run ID. */ }
  }
  return dispatched;
}

/**
 * A due evaluation that cannot be scored yet stays BLOCKED (never a fabricated terminal score),
 * and the owner's investigation shows why in `progress.evaluation`.
 */
export async function recordBlockedEvaluation(scheduleId: string, reason: string, now: () => number = Date.now): Promise<void> {
  const schedules = await getCollection(COLLECTIONS.evaluationSchedules);
  const row = EvaluationScheduleSchema.safeParse(await schedules.findOne({ scheduleId }));
  await schedules.updateOne({ scheduleId, status: { $ne: "COMPLETED" } }, { $set: { status: "BLOCKED", blockedReason: reason } });
  if (!row.success) return;
  const investigations = await getCollection(COLLECTIONS.investigations);
  await investigations.updateOne({ kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: row.data.investigationId },
    { $set: { "progress.evaluation": { status: "WAITING", updatedAt: new Date(now()).toISOString(), detail: `Observation window ended. ${reason} The committed forecast is unchanged.` } } },
    { writeConcern: { w: "majority", j: true } });
}
