import "server-only";
import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { DecimalStringSchema, EvidenceRefSchema, NetworkSchema, ObservedOutcomeSchema, PredictionSchema, UtcIsoTimestampSchema } from "@/shared/schemas";
import type { ObservedOutcome, Prediction } from "@/shared/types";

/** The adapter queries the original source/pair/window, never a current spot substitute. */
export type OutcomeObservationRequest = Prediction;
export const PriceObservationSchema = z.object({
  priceUsd: DecimalStringSchema,
  observedAt: UtcIsoTimestampSchema,
  source: z.string().min(1),
  network: NetworkSchema,
  pair: z.string().min(1),
  samplingRule: z.string().min(1),
  evidence: EvidenceRefSchema,
});
export type PriceObservation = z.infer<typeof PriceObservationSchema>;
export type PriceObserver = (request: OutcomeObservationRequest) => Promise<PriceObservation | null>;

function scaledDecimal(value: string, scale: number): bigint {
  const parsed = DecimalStringSchema.parse(value);
  const negative = parsed.startsWith("-");
  const [whole, fraction = ""] = (negative ? parsed.slice(1) : parsed).split(".");
  return BigInt(whole + fraction.padEnd(scale, "0")) * (negative ? -1n : 1n);
}

/** Exact comparison; precision is never rounded through Number/parseFloat. */
export function evaluateOutcome(observedPrice: string, baselinePrice: string, lowerBound: string, upperBound: string): 0 | 1 {
  const values = [observedPrice, baselinePrice, lowerBound, upperBound].map(value => DecimalStringSchema.parse(value));
  const scale = Math.max(...values.map(value => value.split(".")[1]?.length ?? 0));
  const [price, baseline, lower, upper] = values.map(value => scaledDecimal(value, scale));
  if (price <= 0n || baseline <= 0n || lower <= 0n || upper < lower) throw new Error("Invalid price range");
  return price >= lower && price <= upper ? 1 : 0;
}

export async function observeOutcome(input: OutcomeObservationRequest, observer: PriceObserver, now: () => number = Date.now): Promise<ObservedOutcome> {
  const prediction = PredictionSchema.parse(input);
  if (prediction.provenance !== "LIVE" || prediction.agent.provenance !== "LIVE") throw new Error("Live prediction required");
  const observedAt = new Date(now()).toISOString();
  const unavailable = (reason: string, status: "UNAVAILABLE" | "INVALID" = "UNAVAILABLE"): ObservedOutcome => ObservedOutcomeSchema.parse({
    predictionId: prediction.predictionId, observedAt, observedPrice: null, status, binaryOutcome: null, reason, provenance: "LIVE",
    sourceEvidence: { sourceId: prediction.source, observedAt, payloadDigest: sha256Hex(canonicalizeJson({ predictionId: prediction.predictionId, reason })), evidenceType: "OUTCOME_OBSERVATION", status: "UNAVAILABLE", unavailableReason: reason },
  });
  const start = Date.parse(prediction.observationStart), end = Date.parse(prediction.observationEnd);
  if (start >= end || Date.parse(prediction.commitDeadline) > start) return unavailable("Invalid prediction window", "INVALID");
  if (now() < end) return unavailable("Observation window has not ended");
  // Until F-05 defines permitted lag/tolerance, earlier samples cannot establish the outcome.
  if (prediction.samplingRule !== "CLOSE_AT_OR_BEFORE_END" || scaledDecimal(prediction.outcomeTolerance, prediction.outcomeTolerance.split(".")[1]?.length ?? 0) !== 0n) {
    return unavailable("Sampling rule or outcome tolerance requires an approved source adapter");
  }
  try {
    const raw = await observer(prediction);
    if (raw === null) return unavailable("Historical price unavailable");
    const observation = PriceObservationSchema.parse(raw);
    if (observation.source !== prediction.source || observation.network !== prediction.network || observation.pair !== prediction.pair || observation.samplingRule !== prediction.samplingRule || observation.evidence.sourceId !== prediction.source) {
      return unavailable("Observation does not match committed source, network, pair and sampling rule", "INVALID");
    }
    if (Date.parse(observation.observedAt) !== end || Date.parse(observation.evidence.observedAt) !== end || observation.evidence.status !== "VERIFIED") {
      return unavailable("Verified evidence at the exact observation deadline is required");
    }
    const binaryOutcome = evaluateOutcome(observation.priceUsd, prediction.baselinePrice, prediction.lowerBound, prediction.upperBound);
    return ObservedOutcomeSchema.parse({ predictionId: prediction.predictionId, sourceEvidence: observation.evidence, observedAt: observation.observedAt, observedPrice: observation.priceUsd, status: "VALID", binaryOutcome, provenance: "LIVE" });
  } catch {
    return unavailable("Historical observation unavailable or malformed");
  }
}
