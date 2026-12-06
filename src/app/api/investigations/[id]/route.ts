import { createTradeAnalysisHandlers } from "@/lib/trade-analysis";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return createTradeAnalysisHandlers().GET(request, (await context.params).id);
}
