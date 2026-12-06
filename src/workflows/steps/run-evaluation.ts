import "server-only";
import type { Collection, Document } from "mongodb";
import { EvaluationUnavailableError, evaluatePrediction, type EvaluationDependencies } from "@/modules/ai/reputation/evaluation-engine";
import { SAUCERSWAP_CANDLE_SOURCE } from "@/modules/ai/reputation/saucerswap-price-observer";
import { verifyOriginalForecast } from "@/modules/ai/forecast-signature";
import { PrivateForecastSchema } from "@/lib/forecast-record";
import type { ENSService } from "@/shared/interfaces";
import type { EvaluationResult } from "@/shared/types";
import { EvaluationScheduleSchema } from "./schedule-evaluation";

export type EvaluationAttempt = "DONE" | "RETRY";

export interface RunEvaluationDeps {
  schedules: () => Promise<Collection<Document>>;
  investigations: () => Promise<Collection<Document>>;
  evaluations: () => Promise<Collection<Document>>;
  web3Service: EvaluationDependencies["web3Service"];
  ensService: Pick<ENSService, "resolveAgentAt">;
  priceObserver: EvaluationDependencies["priceObserver"];
  /** Marks the schedule BLOCKED and explains it on the request; the committed forecast is never changed. */
  block: (scheduleId: string, reason: string) => Promise<void>;
  now?: () => number;
}

function progressFor(result: EvaluationResult) {
  if (result.status === "EVALUATED") return { status: "SUCCEEDED", detail: `Forecast scored: Brier ${result.brierScore} (0 is perfect, 1 is worst).` };
  if (result.status === "EXPIRED_UNREVEALED") return { status: "FAILED", detail: "Forecast was not revealed in time and is recorded as unrevealed; it counts against coverage." };
  return { status: "FAILED", detail: "Forecast proof did not verify (commitment, timing, signature or identity); recorded as INVALID, not scored." };
}

/**
 * One evaluation attempt for a due schedule: reveal and verify the committed forecast, check the
 * historical ENS identity and original signature, observe the outcome from the committed source,
 * then persist one immutable result. A missing outcome price asks the workflow to retry later;
 * missing proofs block instead of guessing. Nothing here can change the committed forecast.
 */
export async function runScheduledEvaluation(scheduleId: string, deps: RunEvaluationDeps, final = false): Promise<EvaluationAttempt> {
  const now = deps.now ?? Date.now;
  const schedules = await deps.schedules();
  const schedule = EvaluationScheduleSchema.parse(await schedules.findOne({ scheduleId }));
  if (schedule.status === "COMPLETED" || schedule.status === "BLOCKED") return "DONE";
  const investigations = await deps.investigations();
  const row = await investigations.findOne({ kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: schedule.investigationId }) as { privateForecast?: unknown } | null;
  const forecast = PrivateForecastSchema.safeParse(row?.privateForecast);
  if (!forecast.success || forecast.data.signedPrediction.prediction.predictionId !== schedule.predictionId) {
    await deps.block(scheduleId, "The original signed forecast could not be loaded for verification.");
    return "DONE";
  }
  if (forecast.data.signedPrediction.prediction.source !== SAUCERSWAP_CANDLE_SOURCE) {
    await deps.block(scheduleId, `No approved outcome price source for "${forecast.data.signedPrediction.prediction.source}".`);
    return "DONE";
  }
  let result: EvaluationResult;
  try {
    result = await evaluatePrediction(schedule.predictionId, {
      web3Service: deps.web3Service, ensService: deps.ensService, priceObserver: deps.priceObserver, now,
      verifyOriginalPrediction: signed => verifyOriginalForecast(signed, forecast.data.originalReport, deps.ensService),
    });
  } catch (error) {
    if (!(error instanceof EvaluationUnavailableError)) throw error;
    if (!final) return "RETRY";
    await deps.block(scheduleId, "The commitment proof or historical ENS identity was unavailable for verification.");
    return "DONE";
  }
  if (result.status === "OUTCOME_UNAVAILABLE") {
    if (!final) return "RETRY";
    await deps.block(scheduleId, "No end-of-window price was available from the committed source.");
    return "DONE";
  }
  const evaluations = await deps.evaluations();
  await evaluations.updateOne({ predictionId: result.predictionId }, { $setOnInsert: result }, { upsert: true });
  // A concurrent attempt may have inserted first; the first stored result is the immutable one.
  const saved = (await evaluations.findOne({ predictionId: result.predictionId }) as EvaluationResult | null) ?? result;
  await schedules.updateOne({ scheduleId, status: { $ne: "COMPLETED" } }, { $set: { status: "COMPLETED", evaluationId: saved.evaluationId } });
  await investigations.updateOne({ kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: schedule.investigationId },
    { $set: { "progress.evaluation": { ...progressFor(saved), updatedAt: new Date(now()).toISOString() } } },
    { writeConcern: { w: "majority", j: true } });
  return "DONE";
}
