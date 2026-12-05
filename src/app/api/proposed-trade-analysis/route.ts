import { NextResponse } from "next/server";
import { collectProposalEvidence } from "@/modules/ai/economics/proposal-evidence";
import { loadLiveObservations, inspectHederaToken } from "@/modules/ai/live-observations";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
export const runtime = "nodejs";
/** Fixed public read-only assessment of the user-requested test proposal. No payment or execution. */
export async function GET() {
  const input = { tokenSymbol: "USDC", tokenAddress: "0.0.429274", chainId: 296 as const };
  const [proposal, result, providerFacts] = await Promise.all([
    collectProposalEvidence(AbortSignal.timeout(12000)),
    runInvestigation(input.tokenSymbol, input.tokenAddress, input.chainId, { loadObservations: loadLiveObservations }),
    inspectHederaToken(input).catch(() => null),
  ]);
  const { observations: _observations, ...analysis } = result; void _observations;
  return NextResponse.json({ ...analysis, decision: proposal.economicAssessment.decision, proposal, providerFacts,
    instrument: { name: "USDC — proposed 1,000 HBAR swap", tokenId: input.tokenAddress, network: "Hedera Testnet", note: "5 HBAR AI tariff. Economic FAIL is separate from execution authorization; USD reference prices are provider values, not a $1 USDC peg assumption." },
    chartHistory: result.priceHistory ?? [], mode: "READ_ONLY_PROPOSED_TRADE" }, { headers: { "Cache-Control": "public, max-age=15" } });
}
