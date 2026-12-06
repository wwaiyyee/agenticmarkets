import { createHistoryHandler } from "@/lib/history";
import { createTradeAnalysisHandlers } from "@/lib/trade-analysis";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = createHistoryHandler();
export const POST = createTradeAnalysisHandlers().POST;
