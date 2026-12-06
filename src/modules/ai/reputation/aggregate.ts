import "server-only";
import { canonicalizeJson } from "@/shared/canonical";
import { AgentIdentitySchema, EvaluationResultSchema, PredictionSchema } from "@/shared/schemas";
import type { AgentIdentity, EvaluationResult, Prediction } from "@/shared/types";
import { deduplicateEvaluations } from "./evaluation-engine";

function identityKey(value: AgentIdentity): string {
  return canonicalizeJson({ name: value.ensName, version: value.version, role: value.role, signer: value.signingAddress.toLowerCase(), resolver: value.resolverAddress.toLowerCase(), chainId: value.chainId });
}
function scoreUnits(value: string | null): bigint {
  if (value === null || !/^(0|1)(\.\d{1,8})?$/.test(value)) throw new Error("Invalid evaluated Brier score");
  const [whole, fraction = ""] = value.split(".");
  const units = BigInt(whole + fraction.padEnd(8, "0"));
  if (units > 100000000n) throw new Error("Invalid evaluated Brier score");
  return units;
}

/** Caller supplies every committed forecast, including those without evaluation attempts. */
export function aggregateAgentReputation(identityValue: AgentIdentity, committedValues: Prediction[], evaluationValues: EvaluationResult[]) {
  const identity = AgentIdentitySchema.parse(identityValue);
  if (identity.provenance !== "LIVE") throw new Error("Live reputation identity required");
  const committed = new Map<string, Prediction>();
  for (const value of committedValues) {
    const prediction = PredictionSchema.parse(value);
    if (prediction.provenance !== "LIVE" || prediction.agent.provenance !== "LIVE" || identityKey(prediction.agent) !== identityKey(identity)) continue;
    const previous = committed.get(prediction.predictionId);
    if (previous && canonicalizeJson(previous) !== canonicalizeJson(prediction)) throw new Error("Conflicting committed prediction");
    committed.set(prediction.predictionId, prediction);
  }
  const relevant = evaluationValues.map(value => EvaluationResultSchema.parse(value)).filter(value => {
    const prediction = committed.get(value.predictionId);
    return prediction && value.provenance === "LIVE" && canonicalizeJson(value.identitySnapshot) === canonicalizeJson(prediction.agent);
  });
  const evaluations = deduplicateEvaluations(relevant);
  const counts = { totalCommitted: committed.size, evaluated: 0, invalid: 0, unavailable: 0, unrevealed: 0, pending: committed.size - evaluations.length };
  let sum = 0n;
  for (const evaluation of evaluations) {
    if (evaluation.status === "EVALUATED") { sum += scoreUnits(evaluation.brierScore); counts.evaluated++; }
    else if (evaluation.status === "INVALID") counts.invalid++;
    else if (evaluation.status === "OUTCOME_UNAVAILABLE") counts.unavailable++;
    else counts.unrevealed++;
  }
  // Round the exact rational mean to eight decimal places, half up, for display/storage.
  const mean = counts.evaluated ? (sum * 2n + BigInt(counts.evaluated)) / (2n * BigInt(counts.evaluated)) : null;
  return { identity, counts, averageBrierScore: mean === null ? null : `${mean / 100000000n}.${(mean % 100000000n).toString().padStart(8, "0")}`, coverage: committed.size ? counts.evaluated / committed.size : 0 };
}
