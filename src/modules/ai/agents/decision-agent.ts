import type { AgentReport, InvestigationState } from "./types";
import { analysisTime, sourceEvidence, unavailable } from "./report";

export async function decisionAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const stress = state.stressResults?.validation;
  const stressReason = stress ? `Stress validation: ${stress.passed} pass, ${stress.failed} fail; ${stress.missingEvidence} missing-evidence failures, ${stress.scenarioBreaches} measured breaches. ${stress.decisionReady ? "Evidence complete; evaluate measured limits." : "Evidence incomplete: a reliable favorable trade conclusion is withheld."} ` : "";
  const reports = [state.marketReport, state.securityReport, state.liquidityReport, state.redteamReport, state.simulationReport];
  if (reports.some(report => !report || report.status !== "AVAILABLE" || report.riskScore === undefined)) {
    const primary = [state.marketReport, state.securityReport, state.liquidityReport].filter((r): r is AgentReport => Boolean(r && r.status !== "UNAVAILABLE" && r.evidence.length));
    if (!primary.length) return { decisionReport: unavailable("decision", "No evidence-backed primary report is available for synthesis.", state) };
    const supplied = reports.filter((r): r is AgentReport => r !== undefined);
    return { decisionReport: { role: "decision", status: "PARTIAL", method: "partial-evidence-synthesis/v1", recommendation: "INVESTIGATE", confidence: 0,
      reasoning: stressReason + "Partial analysis; no trade approval or profit conclusion.\n\n" + supplied.map(r => `${r.role.toUpperCase()} (${r.status}): ${r.reasoning}`).join("\n\n"),
      evidence: sourceEvidence(supplied), timestamp: analysisTime(state) } };
  }
  const complete = reports as AgentReport[];
  const risk = Math.round(complete.reduce((sum, report) => sum + report.riskScore!, 0) / complete.length);
  return { decisionReport: {
    role: "decision", status: "AVAILABLE", method: "five-specialist-synthesis/v2", riskScore: risk,
    confidence: Math.min(...complete.map(report => report.confidence)),
    recommendation: complete.some(report => report.recommendation === "REJECT") ? "REJECT" : "INVESTIGATE",
    reasoning: stressReason + complete.map(report => `${report.role.toUpperCase()}: ${report.recommendation}; ${report.reasoning}`).join("\n\n"),
    evidence: sourceEvidence(complete), timestamp: analysisTime(state),
  } };
}
