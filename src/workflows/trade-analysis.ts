import { performTradeAnalysis } from "./steps/trade-analysis";

/** Only an opaque record ID crosses Workflow's persisted argument boundary. */
export async function tradeAnalysisWorkflow(investigationId: string): Promise<void> {
  "use workflow";
  await performTradeAnalysis(investigationId);
}
