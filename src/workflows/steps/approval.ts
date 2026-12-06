import { FatalError } from "workflow";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { TradeAnalysisRecordSchema } from "@/lib/trade-analysis-store";
import { createServiceRegistry, createUserSwapPreparer, getAllowedExecutionRouter, verifyStoredCommitment } from "@/lib/services";
import { loadServerConfig } from "@/lib/config";
import { runApprovalGraph } from "@/modules/ai/agents/approval-graph";
import { verifyOriginalForecast } from "@/modules/ai/forecast-signature";
import { Sha256HexSchema } from "@/shared/schemas";

export async function continueApprovedInvestigation(id: string): Promise<void> {
  "use step";
  try {
    Sha256HexSchema.parse(id);
    const collection = await getCollection(COLLECTIONS.investigations);
    const record = TradeAnalysisRecordSchema.parse(await collection.findOne({ investigationId: id, kind: "READ_ONLY_TRADE_ANALYSIS_V1" }));
    if (!record.review || !record.result || record.investigationState !== "COMPLETED") throw new Error("Review unavailable");
    if (["CONFIRMED", "REVIEWED", "DECLINED", "INELIGIBLE"].includes(record.continuation?.status ?? "")) return;
    const services = createServiceRegistry(), config = loadServerConfig();
    const filter = { investigationId: id, userAddress: record.userAddress, "review.resultDigest": record.review.resultDigest };
    const writeConcern = { w: "majority" as const, j: true };
    await runApprovalGraph(record, {
      web3: services.web3, ens: services.ens, prepareUserSwap: createUserSwapPreparer(), route: getAllowedExecutionRouter,
      executionEnabled: config.ENABLE_TESTNET_EXECUTION, autonomousEnabled: config.ENABLE_AUTONOMOUS_EXECUTION, demoReviewOverride: config.ENABLE_DEMO_REVIEW_OVERRIDE,
      verifyForecast: async value => Boolean(value.privateForecast?.receipt && await verifyOriginalForecast(value.privateForecast.signedPrediction, value.privateForecast.originalReport, services.ens) && await verifyStoredCommitment(value.privateForecast.signedPrediction, value.privateForecast.receipt)),
      save: async continuation => {
        const saved = await collection.updateOne(filter, { $set: { continuation, executionState: continuation.status === "CONFIRMED" ? "CONFIRMED" : continuation.status === "PREPARED" ? "PREPARED" : continuation.status === "UNKNOWN" ? "UNKNOWN" : continuation.status === "FAILED" ? "FAILED" : "NOT_REQUESTED" } }, { writeConcern });
        if (saved.matchedCount !== 1) throw new Error("Review ownership changed");
      },
      progress: async (stage, value) => { await collection.updateOne(filter, { $set: { [`progress.${stage}`]: value } }, { writeConcern }); },
    });
  } catch { throw new FatalError("Approved investigation continuation unavailable; reconcile its saved state before retrying"); }
}
continueApprovedInvestigation.maxRetries = 0;
