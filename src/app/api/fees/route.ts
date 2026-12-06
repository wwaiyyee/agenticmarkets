import { loadFeeSettings } from "@/lib/service-fees";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Public fee schedule: whether fees are on, the treasury and the amounts. No secrets. */
export async function GET() {
  try {
    const fees = loadFeeSettings();
    return Response.json(fees
      ? { enabled: true, network: "hedera-testnet", chainId: 296, recipientAccountId: fees.recipientAccountId, recipientEvm: fees.recipientEvm, analysisFeeTinybars: fees.analysisFeeTinybars.toString(), swapFeeBps: fees.swapFeeBps }
      : { enabled: false }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ enabled: false, error: "Fee configuration unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
