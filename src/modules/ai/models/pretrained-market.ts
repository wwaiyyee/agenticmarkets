import "server-only";
import { createHash } from "node:crypto";
import { canonicalizeJson } from "@/shared/canonical";
import { z } from "zod";
import { MarketObservationSchema } from "../evidence";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const probability = z.number().finite().min(0).max(1);
export const PretrainedManifestSchema = z.object({
  modelId: z.string().min(1).max(100), version: z.string().min(1).max(100), artifactSha256: digest,
  featureVersion: z.literal("returns-20/v1"), target: z.literal("price-in-range"),
  chainId: z.union([z.literal(296), z.literal(11155111)]), tokenAddress: z.string().min(1),
  sampleIntervalSeconds: z.number().int().min(1).max(86400),
  horizonSeconds: z.number().int().min(60).max(86400),
  lowerRatio: z.number().finite().positive().max(1), upperRatio: z.number().finite().min(1),
  trainedThrough: z.string().datetime({ offset: true }),
  evaluation: z.object({
    datasetSha256: digest, start: z.string().datetime({ offset: true }), end: z.string().datetime({ offset: true }),
    sampleCount: z.number().int().min(100), brier: probability, baselineBrier: probability,
  }).strict(),
}).strict().superRefine((m, ctx) => {
  if (Date.parse(m.trainedThrough) >= Date.parse(m.evaluation.start) || Date.parse(m.evaluation.start) >= Date.parse(m.evaluation.end)) {
    ctx.addIssue({ code: "custom", message: "Training and held-out evaluation must have disjoint ordered time windows" });
  }
  if (m.evaluation.brier >= m.evaluation.baselineBrier) ctx.addIssue({ code: "custom", message: "Model must outperform its evaluated baseline before activation" });
});
export const LearnedPredictionSchema = z.object({
  modelId: z.string().min(1), modelVersion: z.string().min(1), artifactSha256: digest,
  target: z.literal("price-in-range"), probabilityBps: z.number().int().min(0).max(10000),
  baselinePriceUsd: z.number().finite().positive(), lowerPriceUsd: z.number().finite().positive(), upperPriceUsd: z.number().finite().positive(),
  observationStart: z.string().datetime({ offset: true }), observationEnd: z.string().datetime({ offset: true }),
  source: z.string().min(1), sourcePayloadDigest: digest,
}).strict();
export type LearnedPrediction = z.infer<typeof LearnedPredictionSchema>;
export interface MarketPredictor {
  predict(observation: z.infer<typeof MarketObservationSchema>, signal: AbortSignal): Promise<LearnedPrediction>;
}
export type MarketFeatures = readonly number[];

/** Artifact and manifest are explicitly approved by the server operator after
 * dataset/backtest review. This boundary checks bindings; metadata cannot prove
 * that training or evaluation was performed honestly. No download/remote URL execution. */
export function createPretrainedMarketAdapter(options: {
  manifest: unknown; artifact: Uint8Array; approvedManifestSha256: string;
  infer: (artifact: Uint8Array, features: MarketFeatures, signal: AbortSignal) => Promise<unknown>;
}): MarketPredictor {
  const manifest = PretrainedManifestSchema.parse(options.manifest);
  const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
  if (hash(canonicalizeJson(manifest)) !== options.approvedManifestSha256) throw new Error("Model manifest not approved");
  const artifact = new Uint8Array(options.artifact);
  if (hash(artifact) !== manifest.artifactSha256) throw new Error("Model artifact digest mismatch");
  return {
    async predict(raw, signal) {
      const observation = MarketObservationSchema.parse(raw);
      if (observation.chainId !== manifest.chainId || observation.tokenAddress.toLowerCase() !== manifest.tokenAddress.toLowerCase()) throw new Error("Model domain mismatch");
      if (Date.parse(observation.observedAt) <= Date.parse(manifest.evaluation.end)) throw new Error("Inference overlaps held-out evaluation window");
      const samples = observation.history.slice(-21);
      if (samples.length !== 21 || samples.some((sample, i) => i > 0 && sample.timestamp - samples[i - 1].timestamp !== manifest.sampleIntervalSeconds * 1000)) throw new Error("Model sampling interval mismatch");
      if (samples.at(-1)!.timestamp > Date.parse(observation.observedAt) || Date.parse(observation.observedAt) - samples.at(-1)!.timestamp > 300000) throw new Error("Model history stale or future-dated");
      const prices = observation.history.map(sample => sample.price);
      const returns = prices.slice(-21).slice(1).map((price, i) => Math.log(price / prices[prices.length - 21 + i]));
      if (returns.length !== 20 || !returns.every(Number.isFinite)) throw new Error("Invalid model features");
      if (signal.aborted) throw new Error("Inference aborted");
      const output = z.object({ probability }).strict().parse(await options.infer(new Uint8Array(artifact), Object.freeze(returns), signal));
      if (signal.aborted) throw new Error("Inference aborted");
      const baseline = observation.priceUsd;
      return LearnedPredictionSchema.parse({ modelId: manifest.modelId, modelVersion: manifest.version, artifactSha256: manifest.artifactSha256,
        target: manifest.target, probabilityBps: Math.round(output.probability * 10000), baselinePriceUsd: baseline,
        lowerPriceUsd: baseline * manifest.lowerRatio, upperPriceUsd: baseline * manifest.upperRatio,
        observationStart: observation.observedAt, observationEnd: new Date(Date.parse(observation.observedAt) + manifest.horizonSeconds * 1000).toISOString(),
        source: observation.source, sourcePayloadDigest: observation.payloadDigest });
    },
  };
}
