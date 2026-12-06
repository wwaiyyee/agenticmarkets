import type { InvestigationState } from "./types";
import { analysisTime, sourceEvidence, unavailable } from "./report";
import { runStressSuite } from "../simulation/engine";

export async function simulationAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const stress = runStressSuite(state);
  const summary = `${stress.total} fixed stress checks: ${stress.passed} pass, ${stress.failed} fail, ${stress.unavailable} unavailable. Validation gate: ${stress.validation.passed} PASS / ${stress.validation.failed} FAIL (${stress.validation.missingEvidence} missing-evidence failures, ${stress.validation.scenarioBreaches} measured breaches). Decision-ready: ${stress.validation.decisionReady}. Hypothetical shocks are not predicted event probabilities.`;
  const simulationReport = stress.unavailable === stress.total || Object.keys(state.observations ?? {}).length === 0 ? unavailable("simulation", summary, state) : {
    role: "simulation" as const, status: stress.unavailable ? "PARTIAL" as const : "AVAILABLE" as const, method: stress.catalogVersion,
    // Breach fraction is a deterministic sensitivity score, not financial loss probability.
    ...(stress.unavailable ? {} : { riskScore: Math.round(stress.failed / stress.total * 100) }), confidence: 0,
    recommendation: "INVESTIGATE" as const, reasoning: summary,
    evidence: [...sourceEvidence([state.marketReport, state.securityReport, state.liquidityReport]),
      { type: "simulation" as const, value: summary, source: stress.catalogVersion, observedAt: analysisTime(state) },
      ...[...new Map(stress.results.filter(result => result.status !== "PASS").map(result => [result.reason, result])).values()].slice(0, 20).map(result => ({ type: "simulation" as const, value: `${result.id}: ${result.status}; ${result.reason}`,
        source: stress.catalogVersion, observedAt: analysisTime(state) }))], timestamp: analysisTime(state),
  };
  return { simulationReport, stressResults: stress };
}
