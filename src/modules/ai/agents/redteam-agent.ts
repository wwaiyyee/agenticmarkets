import type { InvestigationState } from "./types";
import { analysisTime, sourceEvidence } from "./report";
import { EVIDENCE_MAX_AGE_MS } from "../evidence";

export async function redteamAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const now = Date.parse(analysisTime(state));
  const issues: string[] = [];
  for (const [role, report] of [["market", state.marketReport], ["security", state.securityReport], ["liquidity", state.liquidityReport]] as const) {
    if (!report || report.status === "UNAVAILABLE") { issues.push(`${role}: evidence unavailable`); continue; }
    for (const evidence of report.evidence) {
      const age = now - Date.parse(evidence.observedAt);
      if (!Number.isFinite(age) || age < 0 || age > EVIDENCE_MAX_AGE_MS) issues.push(`${role}: invalid or stale source timestamp`);
    }
  }
  if (state.observations?.market?.volume24hUsd === undefined) issues.push("market: volume confirmation unavailable");
  if (state.observations?.liquidity?.quotePriceImpactBps === undefined && state.observations?.quote?.quote.priceImpactBps == null) issues.push("liquidity: trade-specific quote impact unavailable");
  if (state.observations?.hts) {
    issues.push("security: HTS key ownership, authority isolation and backing unverified");
    if (state.observations.hts.deleted || state.observations.hts.paused) issues.push("security: HTS token deleted or paused");
  } else if (state.observations?.security?.sourceCode === undefined) issues.push("security: source screening unavailable");
  const summary = issues.length ? issues.join("; ") : "Source timestamps and supplied report coverage checked. Differing specialist recommendations are not factual contradictions.";
  return { redteamReport: {
    role: "redteam", status: "AVAILABLE", method: "evidence-validation/v3", recommendation: "INVESTIGATE",
    confidence: 0, riskScore: Math.min(100, issues.length * 20), reasoning: summary,
    evidence: [...sourceEvidence([state.marketReport, state.securityReport, state.liquidityReport]), { type: "reasoning", value: summary, source: "Deterministic report validation", observedAt: analysisTime(state) }],
    timestamp: analysisTime(state),
  } };
}
