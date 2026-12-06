import { createHistoryHandler } from "@/lib/history";
import { createTradeAnalysisHandlers } from "@/lib/trade-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = createHistoryHandler();

// Workflow dispatch is optional; inline execution is the fallback.
let dispatch: ((id: string) => Promise<void>) | undefined;
try {
  // Dynamic import allows graceful degradation when workflow package is unavailable.
  const { dispatchTradeAnalysis } = await import("@/lib/trade-analysis-dispatch");
  dispatch = dispatchTradeAnalysis;
} catch {
  // Workflow API not available; investigations run inline.
}

export const POST = createTradeAnalysisHandlers({ dispatch }).POST;
