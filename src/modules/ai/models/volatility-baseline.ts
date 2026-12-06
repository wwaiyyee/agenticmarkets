import "server-only";
import { createHash } from "node:crypto";
import { canonicalizeJson } from "@/shared/canonical";
import type { z } from "zod";
import { MarketObservationSchema } from "../evidence";
import { LearnedPredictionSchema, type LearnedPrediction, type MarketPredictor } from "./pretrained-market";

/**
 * Deterministic statistical baseline, not a trained model. It estimates realised volatility from
 * the provider's own price history and returns the probability that the price at the end of the
 * window stays within a fixed band around the current price, assuming driftless log-normal moves.
 * Its quality is measured afterwards by the Brier score, like any other forecaster.
 */
export const VOLATILITY_BASELINE = Object.freeze({
  modelId: "aura-volatility-baseline",
  modelVersion: "1.0.0",
  method: "driftless-lognormal-range/v1",
  bandRatio: 0.02,
  /** The window opens after HCS consensus on the commitment (forecast-commitment requires at least 60 s). */
  startDelaySeconds: 180,
  minReturns: 20,
  minProbabilityBps: 100,
  maxProbabilityBps: 9900,
});

type Observation = z.infer<typeof MarketObservationSchema>;

/** Abramowitz & Stegun 7.1.26; absolute error below 1.5e-7. */
function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Realised variance per second from irregularly spaced points: sum of squared log returns over elapsed time. */
export function variancePerSecond(history: Observation["history"]): number {
  const points = [...history].sort((a, b) => a.timestamp - b.timestamp);
  let squared = 0, seconds = 0, returns = 0;
  for (let i = 1; i < points.length; i++) {
    const dt = (points[i].timestamp - points[i - 1].timestamp) / 1000;
    if (dt <= 0) continue;
    const r = Math.log(points[i].price / points[i - 1].price);
    squared += r * r; seconds += dt; returns++;
  }
  if (returns < VOLATILITY_BASELINE.minReturns || seconds <= 0) throw new Error("Not enough price history for a volatility estimate");
  const variance = squared / seconds;
  if (!Number.isFinite(variance) || variance <= 0) throw new Error("Price history shows no measurable volatility");
  return variance;
}

export function createVolatilityBaselinePredictor(options: { horizonSeconds: number; now?: () => number }): MarketPredictor {
  if (!Number.isInteger(options.horizonSeconds) || options.horizonSeconds < 60 || options.horizonSeconds > 86_400) throw new Error("Invalid forecast horizon");
  const params = { ...VOLATILITY_BASELINE, horizonSeconds: options.horizonSeconds };
  const artifactSha256 = createHash("sha256").update(canonicalizeJson(params)).digest("hex");
  return {
    async predict(raw): Promise<LearnedPrediction> {
      const observation = MarketObservationSchema.parse(raw);
      const variance = variancePerSecond(observation.history);
      const start = (options.now ?? Date.now)() + params.startDelaySeconds * 1000;
      const end = start + params.horizonSeconds * 1000;
      // The band is fixed at prediction time, so uncertainty accrues from now until the window closes.
      const spread = Math.sqrt(variance * (params.startDelaySeconds + params.horizonSeconds));
      const probability = normalCdf(Math.log(1 + params.bandRatio) / spread) - normalCdf(Math.log(1 - params.bandRatio) / spread);
      const probabilityBps = Math.min(params.maxProbabilityBps, Math.max(params.minProbabilityBps, Math.round(probability * 10_000)));
      const baseline = observation.priceUsd;
      return LearnedPredictionSchema.parse({
        modelId: params.modelId, modelVersion: params.modelVersion, artifactSha256, target: "price-in-range", probabilityBps,
        baselinePriceUsd: baseline, lowerPriceUsd: baseline * (1 - params.bandRatio), upperPriceUsd: baseline * (1 + params.bandRatio),
        observationStart: new Date(start).toISOString(), observationEnd: new Date(end).toISOString(),
        source: observation.source, sourcePayloadDigest: observation.payloadDigest,
      });
    },
  };
}
