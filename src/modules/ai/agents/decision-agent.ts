import type { AgentReport, InvestigationState } from "./types";
import { analysisTime, unavailable } from "./report";

export async function decisionAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const reports = [state.marketReport, state.securityReport, state.liquidityReport, state.redteamReport, state.simulationReport];
  if (reports.some(report => !report || report.status !== "AVAILABLE" || report.riskScore === undefined)) {
    return { decisionReport: unavailable("decision", "Synthesis incomplete: all five specialist reports need available evidence. No default volatility or substitute risk is used.", state) };
  }
  const complete = reports as AgentReport[];
  const risk = Math.round(complete.reduce((sum, report) => sum + report.riskScore!, 0) / complete.length);
  return { decisionReport: {
    role: "decision", status: "AVAILABLE", method: "five-specialist-synthesis/v2", riskScore: risk,
    confidence: Math.min(...complete.map(report => report.confidence)),
    recommendation: complete.some(report => report.recommendation === "REJECT") ? "REJECT" : "INVESTIGATE",
    reasoning: complete.map(report => `${report.role}: ${report.recommendation}; ${report.reasoning}`).join(" | "),
    evidence: complete.flatMap(report => report.evidence), timestamp: analysisTime(state),
  } };
}
