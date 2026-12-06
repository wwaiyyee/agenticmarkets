import "server-only";
import type { Collection, Document } from "mongodb";
import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { CommitmentReceiptSchema, DecimalStringSchema, PredictionSchema, SCHEMA_VERSION } from "@/shared/schemas";
import type { CommitmentReceipt, Network, Prediction, SignedPrediction } from "@/shared/types";
import type { Web3Service } from "@/shared/interfaces";
import type { InvestigationState } from "@/modules/ai/agents/types";
import { LearnedPredictionSchema } from "@/modules/ai/models/pretrained-market";
import { signForecast } from "@/modules/ai/forecast-signature";
import { PrivateForecastSchema, type PrivateForecast } from "./forecast-record";

/** Progress the graph shows for the commitment stage. */
export type ForecastOutcome = { status: "SUCCEEDED" | "WAITING"; detail: string };

export type ForecastCommitmentDeps = {
  investigationId: string;
  network: Network;
  /** Market agent signing key from ENS_AGENT_KEYS_JSON; never logged or returned. */
  marketSigningKey?: string;
  web3: Pick<Web3Service, "commitPrediction">;
  load(): Promise<PrivateForecast | null>;
  /** Insert-once; returns whichever forecast is stored after the write. */
  save(forecast: PrivateForecast): Promise<PrivateForecast>;
  saveReceipt(predictionId: string, receipt: CommitmentReceipt, scheduleId?: string): Promise<void>;
  verifyCommitment(signed: SignedPrediction, receipt: CommitmentReceipt): Promise<boolean>;
  schedule(signed: SignedPrediction, receipt: CommitmentReceipt): Promise<string>;
  /** Writes `progress.evaluation` once evaluation is scheduled. Never includes forecast contents. */
  reportEvaluation?: (progress: ForecastOutcome) => Promise<void>;
  now?: () => number;
  /** Time HCS consensus needs before the observation window opens. */
  consensusMarginMs?: number;
};

const AgentKeysSchema = z.object({ market: z.string().regex(/^0x[0-9a-fA-F]{64}$/) }).passthrough();

/** Reads only the market key; malformed or absent configuration yields undefined, never an error text. */
export function marketSigningKey(agentKeysJson: string | undefined): string | undefined {
  if (!agentKeysJson) return undefined;
  try { return AgentKeysSchema.parse(JSON.parse(agentKeysJson)).market; } catch { return undefined; }
}

function decimal(value: number): string {
  if (!Number.isFinite(value) || value <= 0) throw new Error("Forecast price must be positive");
  const text = /e/i.test(String(value)) ? value.toFixed(20).replace(/\.?0+$/, "") : String(value);
  return DecimalStringSchema.parse(text);
}

const waiting = (detail: string): ForecastOutcome => ({ status: "WAITING", detail });

/** Builds the market forecast from an approved model's output. Returns null when it cannot be committed in time. */
export function buildMarketPrediction(state: InvestigationState, deps: Pick<ForecastCommitmentDeps, "investigationId" | "network" | "now" | "consensusMarginMs">): Prediction | null {
  const learned = LearnedPredictionSchema.safeParse(state.learnedPrediction);
  const identity = state.reportIdentities?.market;
  if (!learned.success || identity?.status !== "VERIFIED") return null;
  const forecast = learned.data, agent = identity.signedReport.report.identitySnapshot;
  const start = Date.parse(forecast.observationStart), end = Date.parse(forecast.observationEnd);
  if (!(start < end) || start - (deps.now ?? Date.now)() < (deps.consensusMarginMs ?? 60_000)) return null;
  return PredictionSchema.parse({
    predictionId: `prediction:${sha256Hex(canonicalizeJson({ investigationId: deps.investigationId, role: "market" }))}`,
    investigationId: deps.investigationId, agent, network: deps.network,
    pair: `${state.tokenAddress}/USD`, source: forecast.source,
    methodVersion: `${forecast.modelId}@${forecast.modelVersion}#${forecast.artifactSha256}`,
    baselinePrice: decimal(forecast.baselinePriceUsd), lowerBound: decimal(forecast.lowerPriceUsd), upperBound: decimal(forecast.upperPriceUsd),
    pBps: forecast.probabilityBps,
    commitDeadline: new Date(start).toISOString(), observationStart: new Date(start).toISOString(), observationEnd: new Date(end).toISOString(),
    outcomeTolerance: "0", samplingRule: "CLOSE_AT_OR_BEFORE_END", schemaVersion: SCHEMA_VERSION, provenance: "LIVE",
  });
}

/**
 * Sign once, persist the private forecast and original report, then commit through the Web3 HCS
 * lane, verify the exact receipt, and schedule evaluation. A retry reuses the saved signed
 * forecast, so a commitment that may already be on HCS is never replaced. Never throws: a
 * forecast problem must not abort the investigation, and nothing here can authorize execution.
 */
export async function commitMarketForecast(state: InvestigationState, deps: ForecastCommitmentDeps): Promise<ForecastOutcome> {
  try {
    let forecast = await deps.load();
    if (!forecast) {
      const prediction = buildMarketPrediction(state, deps);
      if (!prediction) {
        return waiting(state.learnedPrediction
          ? "Forecast not committed: it needs a verified market report signature and an observation window that opens after HCS consensus."
          : "No approved market forecast model produced a probability, so nothing was signed or committed. Analysis continues for review only.");
      }
      if (!deps.marketSigningKey) return waiting("Forecast not committed: the market agent signing key is not configured.");
      const identity = state.reportIdentities?.market;
      if (identity?.status !== "VERIFIED") return waiting("Forecast not committed: the market report signature is not verified.");
      const signedPrediction = await signForecast(prediction, identity.signedReport.report, deps.marketSigningKey);
      forecast = await deps.save(PrivateForecastSchema.parse({ originalReport: identity.signedReport.report, signedPrediction }));
    }
    const signed = forecast.signedPrediction, predictionId = signed.prediction.predictionId;
    if (forecast.receipt?.state === "VERIFIED" && forecast.scheduleId) {
      return { status: "SUCCEEDED", detail: `Forecast committed on HCS topic ${forecast.receipt.topicId}, sequence ${forecast.receipt.sequenceNumber}; evaluation scheduled.` };
    }
    let receipt: CommitmentReceipt;
    try { receipt = CommitmentReceiptSchema.parse(await deps.web3.commitPrediction(signed)); }
    catch { return waiting("Forecast saved privately; HCS commitment is unavailable or pending. A retry reuses the saved forecast."); }
    if (receipt.state !== "VERIFIED" || !await deps.verifyCommitment(signed, receipt)) {
      await deps.saveReceipt(predictionId, receipt);
      return waiting("Forecast commitment submitted but not yet verified against the mirror node. A retry reconciles the same commitment.");
    }
    const scheduleId = await deps.schedule(signed, receipt);
    await deps.saveReceipt(predictionId, receipt, scheduleId);
    await deps.reportEvaluation?.({ status: "WAITING", detail: `Evaluation scheduled for after ${signed.prediction.observationEnd}. Forecast contents stay private until reveal.` }).catch(() => undefined);
    return { status: "SUCCEEDED", detail: `Forecast committed on HCS topic ${receipt.topicId}, sequence ${receipt.sequenceNumber}; evaluation scheduled.` };
  } catch {
    return waiting("Forecast commitment could not finish. Any saved forecast is reused on retry; no execution depends on this step.");
  }
}

/** Private forecast persistence on the owner's investigation record. GET projections never include it. */
export function createInvestigationForecastStore(collection: Collection<Document>, investigationId: string, owner: string) {
  const filter = { kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId, userAddress: owner.toLowerCase() };
  const writeConcern = { w: "majority" as const, j: true };
  async function load(): Promise<PrivateForecast | null> {
    const row = await collection.findOne(filter, { projection: { privateForecast: 1 }, readConcern: { level: "majority" }, readPreference: "primary" });
    return row?.privateForecast ? PrivateForecastSchema.parse(row.privateForecast) : null;
  }
  return {
    load,
    async save(forecast: PrivateForecast) {
      await collection.updateOne({ ...filter, privateForecast: { $exists: false } }, { $set: { privateForecast: PrivateForecastSchema.parse(forecast), predictionState: "PRIVATE_PENDING" } }, { writeConcern });
      const stored = await load();
      if (!stored) throw new Error("Private forecast was not stored");
      return stored;
    },
    async saveReceipt(predictionId: string, receipt: CommitmentReceipt, scheduleId?: string) {
      const saved = await collection.updateOne({ ...filter, "privateForecast.signedPrediction.prediction.predictionId": predictionId },
        { $set: { "privateForecast.receipt": CommitmentReceiptSchema.parse(receipt), ...(scheduleId ? { "privateForecast.scheduleId": scheduleId } : {}),
          predictionState: receipt.state === "VERIFIED" ? "COMMITTED" : "COMMIT_SUBMITTED" } }, { writeConcern });
      if (saved.matchedCount !== 1) throw new Error("Forecast receipt was not stored");
    },
  };
}

/** Server wiring for one investigation: lazy MongoDB access, stored-commitment verification and durable scheduling. */
export function investigationForecastDeps(investigationId: string, owner: string): Pick<ForecastCommitmentDeps, "load" | "save" | "saveReceipt" | "verifyCommitment" | "schedule"> {
  const store = async () => {
    const { COLLECTIONS, getCollection } = await import("./mongodb");
    return createInvestigationForecastStore(await getCollection(COLLECTIONS.investigations), investigationId, owner);
  };
  return {
    load: async () => (await store()).load(),
    save: async forecast => (await store()).save(forecast),
    saveReceipt: async (predictionId, receipt, scheduleId) => (await store()).saveReceipt(predictionId, receipt, scheduleId),
    verifyCommitment: async (signed, receipt) => (await import("./services")).verifyStoredCommitment(signed, receipt),
    schedule: async (signed, receipt) => (await import("@/workflows/steps/schedule-evaluation")).scheduleEvaluation(signed, receipt),
  };
}
