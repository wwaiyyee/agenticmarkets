import type { AgentReport, InvestigationState } from "./types";
import { analysisTime, sourceEvidence, unavailable } from "./report";

const LABELS: Record<string, string> = {
  market: "Market",
  security: "Security",
  liquidity: "Liquidity",
  redteam: "Red-Team",
  simulation: "Simulation",
};

function shortReason(report: AgentReport): string {
  const firstSentence = report.reasoning.split(/(?<=[.!?])\s+/)[0] ?? report.reasoning;
  return firstSentence.length > 140 ? `${firstSentence.slice(0, 137)}...` : firstSentence;
}

export async function decisionAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const upstream = [state.marketReport, state.securityReport, state.liquidityReport, state.redteamReport, state.simulationReport];
  const supplied = upstream.filter((report): report is AgentReport => report !== undefined);
  if (supplied.length === 0) {
    return { decisionReport: unavailable("decision", "No upstream agent reports were available for final decision synthesis.", state) };
  }

  const scored = supplied.filter((report): report is AgentReport & { riskScore: number } => report.riskScore !== undefined);
  const riskScore = scored.length > 0 ? Math.round(scored.reduce((sum, report) => sum + report.riskScore, 0) / scored.length) : 50;
  const confidence = Math.round(supplied.reduce((sum, report) => sum + report.confidence, 0) / supplied.length);

  const stress = state.stressResults;
  const validation = stress?.validation;
  const rejectedBy = supplied.filter(report => report.recommendation === "REJECT").map(report => LABELS[report.role] ?? report.role);
  const allAvailable = supplied.length === 5 && supplied.every(report => report.status === "AVAILABLE");
  const openChallenges = (state.redTeamChallenges ?? []).filter(challenge => challenge.resolutionStatus !== "ADDRESSED");

  const recommendation: AgentReport["recommendation"] =
    rejectedBy.length > 0 || (scored.length > 0 && riskScore > 65) ? "REJECT"
      : allAvailable && openChallenges.length === 0 && scored.length > 0 && riskScore < 30 && validation?.decisionReady && validation.scenarioBreaches === 0 ? "APPROVE"
        : "INVESTIGATE";

  const headline = recommendation === "APPROVE"
    ? `Decision: APPROVE — Low risk (${riskScore}/100).`
    : recommendation === "REJECT"
      ? `Decision: REJECT — High risk (${riskScore}/100).`
      : `Decision: INVESTIGATE — Moderate or incomplete risk (${riskScore}/100).`;

  const reasons: string[] = [];
  if (rejectedBy.length > 0) reasons.push(`${rejectedBy.join(", ")} flagged high risk (REJECT).`);
  if (openChallenges.length > 0) reasons.push(`${openChallenges.length} red-team challenge(s) remain unresolved and need human review.`);
  if (stress && validation) {
    reasons.push(`Simulation ran ${stress.total} stress checks: ${validation.passed} passed, ${validation.failed} failed (${validation.scenarioBreaches} scenario breaches, ${validation.missingEvidence} missing-evidence checks).`);
  }
  if (!allAvailable) {
    const incomplete = supplied.filter(report => report.status !== "AVAILABLE").map(report => `${LABELS[report.role] ?? report.role} (${report.status.toLowerCase()})`);
    if (incomplete.length > 0) reasons.push(`Limited data from: ${incomplete.join(", ")}.`);
  }
  if (reasons.length === 0) reasons.push("All 5 upstream agents completed full analysis within acceptable risk limits.");

  const agentOutputs = supplied.map(report =>
    `- ${LABELS[report.role] ?? report.role}: ${report.recommendation}${report.riskScore !== undefined ? ` (risk ${report.riskScore}/100)` : ""} — ${shortReason(report)}`
  );

  const reasoning = [headline, reasons.join(" "), "Upstream agent outputs:", ...agentOutputs].join("\n");

  return {
    decisionReport: {
      role: "decision",
      status: "AVAILABLE",
      method: "five-agent-decision-synthesis/v3",
      riskScore,
      confidence,
      recommendation,
      reasoning,
      evidence: sourceEvidence(supplied),
      timestamp: analysisTime(state),
    },
  };
}
