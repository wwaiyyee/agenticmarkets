import { NextResponse } from "next/server";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { inspectHederaToken, loadLiveObservations } from "@/modules/ai/live-observations";
export const runtime = "nodejs";
/** Public, stateless, read-only native-network inspection. No user/private data,
 * database writes, model charges, quote requests, signing or authorization. */
export async function GET() {
  const input = { tokenSymbol: "WHBAR", tokenAddress: "0.0.15058", chainId: 296 as const };
  const providerFacts = await inspectHederaToken(input).catch(() => ({ status: "UNAVAILABLE", reason: "Testnet Mirror Node unavailable." }));
  const result = await runInvestigation(input.tokenSymbol, input.tokenAddress, input.chainId, { loadObservations: loadLiveObservations });
  const { observations: _observations, ...analysis } = result;
  void _observations;
  return NextResponse.json({ ...analysis, providerFacts, instrument: { name: "Wrapped HBAR", tokenId: input.tokenAddress, network: "Hedera Testnet", note: "Explicit wrapped-token market context, not a native HBAR swap quote." }, chartHistory: result.observations?.market?.history ?? [], mode: "PUBLIC_READ_ONLY_NATIVE_INSPECTION" }, { headers: { "Cache-Control": "public, max-age=30" } });
}
