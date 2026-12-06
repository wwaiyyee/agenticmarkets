import type { InvestigationState } from "./agents/types";
import { InternalReportSchema } from "./agents/report";
import { EVIDENCE_MAX_AGE_MS, validateObservations } from "./evidence";

export const POLICY_VERSION = "analysis-policy/2.3.0";
export const POLICY_WEIGHTS = Object.freeze({ market: 20, security: 35, liquidity: 20, redteam: 15, simulation: 10 });
export interface PolicyDecision {
  decision: "REVIEW" | "REJECT";
  analysisRecommendation: "LOW_RISK" | "REVIEW" | "REJECT";
  score?: number;
  reasons: string[];
  criticalViolations: string[];
  missingEvidence: string[];
  agentConsensus: { approve: number; reject: number; investigate: number };
  policyVersion: string;
  timestamp: string;
  executionEligible: false;
  executionBlockers: string[];
}

/** Internal analysis policy only. It cannot issue an ApprovedTradeIntent.
 * Identity, signatures, commitment and live quote authorization belong to the
 * shared service integration. One signed Liquidity report is not execution authority. */
export function evaluatePolicy(state: InvestigationState, now = Date.now()): PolicyDecision {
  const missingEvidence: string[] = [];
  const criticalViolations: string[] = [];
  if (state.liquidityIdentity?.status === "FAILED") missingEvidence.push("Liquidity ENS attribution failed; report not accepted");
  const consensus = { approve: 0, reject: 0, investigate: 0 };
  let weightedRisk = 0;
  for (const role of ["market", "security", "liquidity", "redteam", "simulation", "decision"] as const) {
    const report = state[`${role}Report`];
    const parsed = InternalReportSchema.safeParse(report);
    if (!parsed.success || parsed.data.role !== role || parsed.data.status !== "AVAILABLE") {
      missingEvidence.push(`${role}: valid available report required`); continue;
    }
    const value = parsed.data;
    const timestamps = [value.timestamp, ...value.evidence.map(evidence => evidence.observedAt)];
    if (timestamps.some(timestamp => { const age = now - Date.parse(timestamp); return !Number.isFinite(age) || age < 0 || age > EVIDENCE_MAX_AGE_MS; })) {
      missingEvidence.push(`${role}: stale or invalid timestamp`);
    }
    if (role !== "decision") {
      weightedRisk += value.riskScore! * POLICY_WEIGHTS[role];
      consensus[value.recommendation === "APPROVE" ? "approve" : value.recommendation === "REJECT" ? "reject" : "investigate"]++;
      if (value.recommendation === "REJECT" && value.riskScore! > 70) criticalViolations.push(`${role}: high observed risk`);
    }
  }
  let observations;
  try { observations = validateObservations(state.observations ?? {}, state, now); }
  catch { missingEvidence.push("Evidence origin, timing or shape invalid"); }
  if (!observations?.market) missingEvidence.push("Network-bound market history required");
  if (observations?.hts) {
    if (observations.hts.deleted || observations.hts.paused) criticalViolations.push("HTS token is deleted or paused");
    missingEvidence.push("HTS key ownership, authority isolation and backing verification unavailable");
  } else {
    if (!observations?.security) missingEvidence.push("Security verification unavailable");
    if (observations?.security?.verified === false) criticalViolations.push("Explorer reports source unverified");
    if (!observations?.security?.sourceCode) missingEvidence.push("Source screening unavailable");
  }
  for (const challenge of state.redTeamChallenges ?? []) {
    if (challenge.resolutionStatus !== "ADDRESSED") missingEvidence.push(`Unresolved red-team challenge (${challenge.severity}): ${challenge.description}`);
  }
  if (!observations?.liquidity) missingEvidence.push("Pool evidence unavailable");
  if (observations?.liquidity?.quotePriceImpactBps === undefined && observations?.quote?.quote.priceImpactBps == null) missingEvidence.push("Trade-specific quote impact unavailable");
  if (state.stressResults && !state.stressResults.validation.decisionReady) missingEvidence.push(`Stress validation failed: ${state.stressResults.validation.missingEvidence} required evidence checks failed`);
  const stressBreaches = state.stressResults?.validation.scenarioBreaches ?? 0;
  const stressReasons = stressBreaches ? [`${stressBreaches} measured stress limits failed; favorable assessment withheld`] : [];
  const specialistsReady = (["market", "security", "liquidity", "redteam", "simulation"] as const).every(role => state[`${role}Report`]?.status === "AVAILABLE" && state[`${role}Report`]?.riskScore !== undefined);
  const score = specialistsReady ? Math.round(weightedRisk / 100) : undefined;
  const analysisRecommendation = criticalViolations.length ? "REJECT" : missingEvidence.length > 0 || score === undefined ? "REVIEW"
    : score > 65 ? "REJECT" : score >= 30 || consensus.reject > 0 || stressBreaches > 0 ? "REVIEW" : "LOW_RISK";
  return {
    decision: analysisRecommendation === "REJECT" ? "REJECT" : "REVIEW", analysisRecommendation, score, reasons: [...criticalViolations, ...missingEvidence, ...stressReasons, ...(score === undefined ? [] : [`Weighted risk ${score}/100`])],
    criticalViolations, missingEvidence, agentConsensus: consensus, policyVersion: POLICY_VERSION,
    timestamp: new Date(now).toISOString(), executionEligible: false,
    executionBlockers: [state.liquidityIdentity?.status === "VERIFIED"
      ? "Liquidity report identity/signature verified; remaining agent identities/signatures and forecast proofs are not integrated"
      : "ENS identity/signature verification unavailable for this analysis", "Verified HCS commitment and decision proof not integrated", "Stored intent and live quote authorization not integrated"],
  };
}
