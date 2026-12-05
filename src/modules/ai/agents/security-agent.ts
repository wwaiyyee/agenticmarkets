import type { InvestigationState } from "./types";
import { SecurityModel } from "../models/security-model";
import { validateObservations } from "../evidence";
import { analysisTime, sourced, unavailable } from "./report";

export async function securityAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const observation = validateObservations(state.observations ?? {}, state, Date.parse(analysisTime(state))).security;
  if (!observation) return { securityReport: unavailable("security", "Security evidence unavailable; provider failure does not mean an unverified or unsafe contract.", state) };
  const score = new SecurityModel().predict({ isVerified: observation.verified, sourceCode: observation.sourceCode,
    compiler: observation.compiler, contractAge: observation.contractAgeDays, transactionCount: observation.transactionCount });
  return { contractVerified: observation.verified, securityWarnings: observation.warnings, securityReport: {
    role: "security", status: "AVAILABLE", method: "security-rules/v2", riskScore: score.overallRisk,
    confidence: observation.sourceCode ? 50 : 0,
    recommendation: score.overallRisk > 70 ? "REJECT" : "INVESTIGATE",
    reasoning: ["Rule-based screening, not a security audit or proof of safety.",
      observation.sourceCode ? "Source pattern screening performed." : "Source pattern screening unavailable.",
      "Holder concentration, permission isolation and liquidity lock checks are not supplied by this adapter.",
      ...score.riskFactors.map(factor => factor.description), ...observation.warnings].join(" "),
    evidence: [sourced("contract", observation.verified ? "Explorer source verified" : "Explorer source not verified", observation)],
    timestamp: analysisTime(state),
  } };
}
