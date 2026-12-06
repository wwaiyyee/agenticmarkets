import type { InvestigationState } from "./types";
import { analysisTime, sourceEvidence } from "./report";
import { runStressSuite } from "../simulation/engine";

export async function simulationAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const stress = runStressSuite(state);
  const summary = `${stress.total} stress checks evaluated: ${stress.passed} PASS, ${stress.failed} FAIL (${stress.validation.scenarioBreaches} scenario breaches, ${stress.validation.missingEvidence} missing-evidence checks). Decision-ready: ${stress.validation.decisionReady ? "YES" : "NO"}.`;
  const riskScore = Math.round((stress.failed / stress.total) * 100);
  const confidence = Math.round(((stress.total - stress.validation.missingEvidence) / stress.total) * 100);
  const recommendation = stress.validation.scenarioBreaches > 0 && stress.failed > stress.passed ? "REJECT" as const
    : stress.failed === 0 ? "APPROVE" as const : "INVESTIGATE" as const;
  const simulationReport = {
    role: "simulation" as const,
    status: "AVAILABLE" as const,
    method: stress.catalogVersion,
    riskScore,
    confidence,
    recommendation,
    reasoning: summary,
    evidence: [
      ...sourceEvidence([state.marketReport, state.securityReport, state.liquidityReport]),
      { type: "simulation" as const, value: summary, source: stress.catalogVersion, observedAt: analysisTime(state) },
      ...[...new Map(stress.results.filter(result => result.status !== "PASS").map(result => [result.reason, result])).values()].slice(0, 20).map(result => ({
        type: "simulation" as const,
        value: `${result.id}: ${result.status}; ${result.reason}`,
        source: stress.catalogVersion,
        observedAt: analysisTime(state),
      })),
    ],
    timestamp: analysisTime(state),
  };
  return { simulationReport, stressResults: stress };
}
