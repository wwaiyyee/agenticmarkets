import { InvestigationTelemetrySchema, type InvestigationTelemetry } from "./investigation-telemetry";
import "server-only";
import { MongoServerError, type Collection, type Document } from "mongodb";
import { z } from "zod";
import { InvestigationSummarySchema } from "./history-schema";
import { StoredTradeResultSchema, TradeAnalysisInputSchema, type StoredTradeResult } from "./trade-analysis-schema";
import { TradeRequestSchema } from "@/shared/schemas";
import { FlowStageSchema, InvestigationProgressSchema, StageProgressSchema, type ProgressReporter } from "./investigation-progress";
import { ContinuationSchema, UserReviewSchema } from "./investigation-review-schema";
import { PrivateForecastSchema } from "./forecast-record";

export const TradeAnalysisRecordSchema = InvestigationSummarySchema.extend({
  kind: z.literal("READ_ONLY_TRADE_ANALYSIS_V1"), inputHash: z.string().regex(/^[a-f0-9]{64}$/),
  userAddress: z.string().regex(/^0x[0-9a-f]{40}$/), request: TradeRequestSchema, input: TradeAnalysisInputSchema,
  leaseExpiresAt: z.string().datetime(), result: StoredTradeResultSchema.optional(), error: z.string().optional(),
  progress: InvestigationProgressSchema.optional(),
  telemetry: InvestigationTelemetrySchema.optional(),
  review: UserReviewSchema.optional(), continuation: ContinuationSchema.optional(),
  privateForecast: PrivateForecastSchema.optional(),
});
export type TradeAnalysisRecord = z.infer<typeof TradeAnalysisRecordSchema>;
export interface TradeAnalysisStore {
  claim(record: TradeAnalysisRecord): Promise<{ claimed: boolean; record: TradeAnalysisRecord }>;
  get(id: string, owner: string): Promise<TradeAnalysisRecord | null>;
  complete(id: string, owner: string, result: StoredTradeResult): Promise<void>;
  fail(id: string, owner: string): Promise<void>;
  telemetry?(id: string, owner: string, value: InvestigationTelemetry, appendEvent?: boolean): Promise<void>;
  progress?(id: string, owner: string, ...event: Parameters<ProgressReporter>): Promise<void>;
}

/** Uses the existing unique investigationId and owner/history indexes; no transaction signing. */
export function createTradeAnalysisStore(collection: Collection<Document>, clock = Date.now): TradeAnalysisStore {
  const kind = "READ_ONLY_TRADE_ANALYSIS_V1";
  const writeConcern = { w: "majority" as const, j: true };
  async function get(id: string, owner: string) {
    const filter = { kind, investigationId: id, userAddress: owner.toLowerCase() };
    const row = await collection.findOne(filter, { readConcern: { level: "majority" }, readPreference: "primary" });
    if (!row) return null;
    const record = TradeAnalysisRecordSchema.parse(row);
    if (record.investigationState === "INVESTIGATING" && Date.parse(record.leaseExpiresAt) <= clock()) {
      await collection.updateOne({ ...filter, investigationState: "INVESTIGATING", leaseExpiresAt: record.leaseExpiresAt },
        { $set: { investigationState: "ERROR", error: "Read-only analysis was interrupted. Start a new investigation; no trade was submitted." } }, { writeConcern });
      const latest = await collection.findOne(filter);
      return latest ? TradeAnalysisRecordSchema.parse(latest) : null;
    }
    return record;
  }
  return {
    get,
    async telemetry(id, owner, value, appendEvent = false) {
      const parsed = InvestigationTelemetrySchema.parse(value);
      if (parsed.events?.some(event => event.investigationId !== id)) throw new Error("Telemetry investigation binding mismatch");
      const fields: Record<string, unknown> = {};
      for (const [key, data] of Object.entries(parsed)) {
        if (key === "reports") {
          for (const [role, report] of Object.entries(parsed.reports ?? {})) fields[`telemetry.reports.${role}`] = report;
        } else if (!(appendEvent && key === "events")) fields[`telemetry.${key}`] = data;
      }
      const expressions: Record<string, unknown> = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { $literal: value }]));
      if (appendEvent && parsed.events?.length) expressions["telemetry.events"] = { $concatArrays: [{ $ifNull: ["$telemetry.events", []] }, { $literal: parsed.events }] };
      const update: Document[] = [{ $set: expressions }];
      const saved = await collection.updateOne({ kind, investigationId: id, userAddress: owner.toLowerCase(), investigationState: "INVESTIGATING" }, update, { writeConcern });
      if (!saved.acknowledged || saved.matchedCount !== 1) throw new Error("Investigation telemetry was not stored");
    },
    async progress(id, owner, stageValue, progressValue) {
      const stage = FlowStageSchema.parse(stageValue), progress = StageProgressSchema.parse(progressValue);
      const saved = await collection.updateOne({ kind, investigationId: id, userAddress: owner.toLowerCase(), investigationState: "INVESTIGATING" },
        { $set: { [`progress.${stage}`]: progress } }, { writeConcern });
      if (saved.acknowledged === false || saved.matchedCount === 0) throw new Error("Investigation progress could not be stored");
    },
    async claim(value) {
      const record = TradeAnalysisRecordSchema.parse(value);
      try {
        const saved = await collection.insertOne(record, { writeConcern });
        if (!saved.acknowledged) throw new Error("Analysis storage unavailable");
        return { claimed: true, record };
      } catch (error) {
        if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
        const existing = await get(record.investigationId, record.userAddress);
        if (!existing) throw new Error("Analysis reservation unavailable");
        return { claimed: false, record: existing };
      }
    },
    async complete(id, owner, result) {
      // MongoDB encodes explicit undefined object fields as null by default.
      // Persist the same JSON projection returned by the HTTP boundary.
      const validated = StoredTradeResultSchema.parse(JSON.parse(JSON.stringify(StoredTradeResultSchema.parse(result))));
      if (validated.trade.investigationId !== id || validated.trade.request.investigationId !== id || validated.trade.request.userAddress.toLowerCase() !== owner.toLowerCase()) throw new Error("Analysis result binding mismatch");
      const saved = await collection.updateOne({ kind, investigationId: id, userAddress: owner.toLowerCase(), investigationState: "INVESTIGATING" },
        { $set: { investigationState: "COMPLETED", result: validated,
          "progress.review": { status: "WAITING", updatedAt: new Date(clock()).toISOString(), detail: "Read the six reports and policy decision, then approve or decline this result." } } }, { writeConcern });
      if (saved.modifiedCount !== 1) throw new Error("Analysis completion was not stored");
    },
    async fail(id, owner) {
      await collection.updateOne({ kind, investigationId: id, userAddress: owner.toLowerCase(), investigationState: "INVESTIGATING" },
        { $set: { investigationState: "ERROR", error: "Analysis failed. No transaction was submitted; retry with a new investigation." } }, { writeConcern });
    },
  };
}
