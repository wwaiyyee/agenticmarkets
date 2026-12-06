import { FatalError } from "workflow";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { TradeAnalysisRecordSchema, createTradeAnalysisStore } from "@/lib/trade-analysis-store";
import { analyzeStoredTrade } from "@/lib/trade-analysis";

/** All provider reads, off-chain signing and MongoDB writes belong to this step. */
export async function performTradeAnalysis(investigationId: string): Promise<void> {
  "use step";
  if (!/^[a-f0-9]{64}$/.test(investigationId)) throw new FatalError("Invalid investigation reference");
  try {
    const collection = await getCollection(COLLECTIONS.investigations);
    const row = await collection.findOne({ investigationId, kind: "READ_ONLY_TRADE_ANALYSIS_V1" });
    if (!row) throw new Error("Request missing");
    const record = TradeAnalysisRecordSchema.parse(row);
    if (record.investigationState !== "INVESTIGATING") return;
    const store = createTradeAnalysisStore(collection);
    if (Date.parse(record.leaseExpiresAt) <= Date.now()) { await store.fail(investigationId, record.userAddress); return; }
    try {
      const result = await analyzeStoredTrade(record, { onTelemetry: (value, append) => store.telemetry!(investigationId, record.userAddress, value, append), onProgress: (stage, value) => store.progress!(investigationId, record.userAddress, stage, value) });
      await store.complete(investigationId, record.userAddress, result);
    } catch {
      await store.fail(investigationId, record.userAddress);
      throw new Error("Analysis failed");
    }
  } catch {
    // Workflow errors are persisted; never serialize raw provider/credential errors.
    throw new FatalError("Stored read-only analysis unavailable. No transaction was submitted.");
  }
}
performTradeAnalysis.maxRetries = 0;
