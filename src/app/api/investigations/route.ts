import { createHistoryHandler } from "@/lib/history";
import { createTradeAnalysisHandlers } from "@/lib/trade-analysis";
import { dispatchTradeAnalysis } from "@/lib/trade-analysis-dispatch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = createHistoryHandler();
export const POST = createTradeAnalysisHandlers({ dispatch: dispatchTradeAnalysis }).POST;
