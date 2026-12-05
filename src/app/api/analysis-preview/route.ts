import { NextResponse } from "next/server";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { inspectHederaToken } from "@/modules/ai/live-observations";
export const runtime = "nodejs";
/** Public, stateless, read-only native-network inspection. No user/private data,
 * database writes, model charges, quote requests, signing or authorization. */
export async function GET() {
  const input = { tokenSymbol: "HBAR", tokenAddress: "HBAR", chainId: 296 as const };
  const providerFacts = await inspectHederaToken(input).catch(() => ({ status: "UNAVAILABLE", reason: "Testnet Mirror Node unavailable." }));
  const result = await runInvestigation(input.tokenSymbol, input.tokenAddress, input.chainId);
  const { observations: _observations, ...analysis } = result;
  void _observations;
  return NextResponse.json({ ...analysis, providerFacts, mode: "PUBLIC_READ_ONLY_NATIVE_INSPECTION" }, { headers: { "Cache-Control": "public, max-age=30" } });
}
