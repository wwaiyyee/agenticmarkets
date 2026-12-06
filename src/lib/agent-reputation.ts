import "server-only";
import type { Collection, Document } from "mongodb";
import { EvaluationResultSchema, PredictionSchema } from "@/shared/schemas";
import type { AgentIdentity, EvaluationResult, Prediction } from "@/shared/types";
import { aggregateAgentReputation } from "@/modules/ai/reputation/aggregate";

export type AgentReputation =
  | { status: "AVAILABLE"; committed: number; evaluated: number; pending: number; invalid: number; unavailable: number; unrevealed: number; averageBrierScore: string | null; coverage: number }
  | { status: "UNAVAILABLE" };

type Sources = { predictions: () => Promise<Collection<Document>>; evaluations: () => Promise<Collection<Document>> };

/**
 * Public track record for one live identity: counts and the mean Brier score only. Forecast
 * contents are read server-side to bind each evaluation to its committed forecast and are never
 * returned. Malformed rows are skipped, and any storage failure is reported as UNAVAILABLE.
 */
export async function loadAgentReputation(identity: AgentIdentity, sources?: Sources): Promise<AgentReputation> {
  try {
    const resolved = sources ?? await (async () => {
      const { COLLECTIONS, getCollection } = await import("./mongodb");
      return { predictions: () => getCollection(COLLECTIONS.predictions), evaluations: () => getCollection(COLLECTIONS.evaluations) };
    })();
    const [predictionRows, evaluationRows] = await Promise.all([
      (await resolved.predictions()).find({ agent: identity.ensName, status: { $in: ["COMMITTED", "REVEALED"] } }, { projection: { "signedPrediction.prediction": 1 } }).limit(1000).toArray(),
      (await resolved.evaluations()).find({ "identitySnapshot.ensName": identity.ensName }).limit(5000).toArray(),
    ]);
    const predictions = predictionRows.flatMap(row => {
      const parsed = PredictionSchema.safeParse((row as { signedPrediction?: { prediction?: unknown } }).signedPrediction?.prediction);
      return parsed.success ? [parsed.data as Prediction] : [];
    });
    const evaluations = evaluationRows.flatMap(row => {
      const parsed = EvaluationResultSchema.safeParse(row);
      return parsed.success ? [parsed.data as EvaluationResult] : [];
    });
    const { counts, averageBrierScore, coverage } = aggregateAgentReputation(identity, predictions, evaluations);
    return { status: "AVAILABLE", committed: counts.totalCommitted, evaluated: counts.evaluated, pending: counts.pending, invalid: counts.invalid,
      unavailable: counts.unavailable, unrevealed: counts.unrevealed, averageBrierScore, coverage };
  } catch { return { status: "UNAVAILABLE" }; }
}

/** Short, honest label for the agents table. */
export function reputationLabel(reputation: AgentReputation): string {
  if (reputation.status === "UNAVAILABLE") return "Unavailable";
  if (reputation.committed === 0) return "No committed forecasts yet";
  const score = reputation.averageBrierScore === null ? "no score yet" : `Brier ${reputation.averageBrierScore}`;
  return `${reputation.evaluated} of ${reputation.committed} evaluated · ${score} · coverage ${Math.round(reputation.coverage * 100)}%`;
}
