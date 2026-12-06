import "server-only";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { tradeAnalysisWorkflow } from "@/workflows/trade-analysis";

export async function dispatchTradeAnalysis(id: string): Promise<void> {
  try {
    await start(tradeAnalysisWorkflow, [id], { hook: { token: `read-only-analysis:${id}`, minRetention: "30 days" } });
  } catch (error) {
    // The existing admitted run owns this request. Never create another workflow.
    if (!HookConflictError.is(error)) throw error;
  }
}
