import type { InvestigationState } from "./types";
import { analysisTime, unavailable } from "./report";
import { runStressSuite } from "../simulation/engine";

export async function simulationAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  const stress = runStressSuite(state);
  const summary = `${stress.total} fixed stress checks: ${stress.passed} pass, ${stress.failed} fail, ${stress.unavailable} unavailable. Hypothetical shocks are not predicted event probabilities.`;
  const simulationReport = stress.unavailable === stress.total ? unavailable("simulation", summary, state) : {
    role: "simulation" as const, status: stress.unavailable ? "PARTIAL" as const : "AVAILABLE" as const, method: stress.catalogVersion,
    // Breach fraction is a deterministic sensitivity score, not financial loss probability.
    ...(stress.unavailable ? {} : { riskScore: Math.round(stress.failed / stress.total * 100) }), confidence: 0,
    recommendation: "INVESTIGATE" as const, reasoning: summary,
    evidence: stress.results.map(result => ({ type: "simulation" as const, value: `${result.id}: ${result.status}; ${result.question}; ${result.reason}`,
      source: stress.catalogVersion, observedAt: analysisTime(state) })), timestamp: analysisTime(state),
  };
  return { simulationReport, stressResults: stress };
}
