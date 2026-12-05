/**
 * Deterministic Policy Engine
 * 
 * Makes final APPROVE/REVIEW/REJECT decisions based on:
 * - Critical violations (any agent)
 * - Missing required evidence
 * - Weighted risk score with thresholds
 * - Agent recommendation consensus
 * 
 * Policy CANNOT be overridden by AI agents - mathematical rules only.
 */

import type { InvestigationState, AgentReport } from './agents/types';

export interface PolicyDecision {
  decision: 'APPROVE' | 'REVIEW' | 'REJECT';
  score: number; // Weighted average risk score (0-100)
  reasons: string[];
  criticalViolations: string[];
  missingEvidence: string[];
  agentConsensus: {
    approve: number;
    reject: number;
    investigate: number;
  };
  policyVersion: string;
  timestamp: string;
}

export interface PolicyWeights {
  market: number;      // 20%
  security: number;    // 35%
  liquidity: number;   // 20%
  redteam: number;     // 15%
  simulation: number;  // 10%
}

// Policy configuration
const POLICY_VERSION = '1.0.0';

const DEFAULT_WEIGHTS: PolicyWeights = {
  market: 0.20,
  security: 0.35,
  liquidity: 0.20,
  redteam: 0.15,
  simulation: 0.10
};

// Risk thresholds
const RISK_THRESHOLD_LOW = 30;      // < 30 = APPROVE
const RISK_THRESHOLD_MEDIUM = 65;   // 30-65 = REVIEW
                                     // > 65 = REJECT

/**
 * Evaluate investigation state and make policy decision
 */
export function evaluatePolicy(
  state: InvestigationState,
  weights: PolicyWeights = DEFAULT_WEIGHTS
): PolicyDecision {
  const reasons: string[] = [];
  const criticalViolations: string[] = [];
  const missingEvidence: string[] = [];
  
  // 1. Check for critical violations from any agent
  const violations = detectCriticalViolations(state);
  if (violations.length > 0) {
    criticalViolations.push(...violations);
    reasons.push(`CRITICAL VIOLATIONS: ${violations.join('; ')}`);
  }
  
  // 2. Check for missing required evidence
  const missing = detectMissingEvidence(state);
  if (missing.length > 0) {
    missingEvidence.push(...missing);
    reasons.push(`MISSING EVIDENCE: ${missing.join(', ')}`);
  }
  
  // 3. Calculate weighted risk score
  const { score, breakdown } = calculateWeightedRisk(state, weights);
  reasons.push(
    `Weighted risk score: ${score.toFixed(1)}/100 (Market: ${breakdown.market.toFixed(1)}, ` +
    `Security: ${breakdown.security.toFixed(1)}, Liquidity: ${breakdown.liquidity.toFixed(1)}, ` +
    `Red-team: ${breakdown.redteam.toFixed(1)}, Simulation: ${breakdown.simulation.toFixed(1)})`
  );
  
  // 4. Analyze agent consensus
  const consensus = calculateConsensus(state);
  reasons.push(
    `Agent consensus: ${consensus.approve} approve, ${consensus.reject} reject, ` +
    `${consensus.investigate} investigate`
  );
  
  // 5. Apply deterministic decision rules
  let decision: 'APPROVE' | 'REVIEW' | 'REJECT';
  
  // Rule 1: Critical violations → REJECT
  if (criticalViolations.length > 0) {
    decision = 'REJECT';
    reasons.push('RULE: Critical violations detected → REJECT');
  }
  // Rule 2: Missing required evidence → REVIEW
  else if (missingEvidence.length > 0) {
    decision = 'REVIEW';
    reasons.push('RULE: Missing required evidence → REVIEW');
  }
  // Rule 3: Risk score thresholds
  else if (score > RISK_THRESHOLD_MEDIUM) {
    decision = 'REJECT';
    reasons.push(`RULE: Risk score ${score.toFixed(1)} > ${RISK_THRESHOLD_MEDIUM} → REJECT`);
  }
  else if (score > RISK_THRESHOLD_LOW) {
    decision = 'REVIEW';
    reasons.push(`RULE: Risk score ${score.toFixed(1)} between ${RISK_THRESHOLD_LOW}-${RISK_THRESHOLD_MEDIUM} → REVIEW`);
  }
  // Rule 4: Majority reject → REJECT
  else if (consensus.reject >= 3) {
    decision = 'REJECT';
    reasons.push(`RULE: ${consensus.reject} agents recommend REJECT → REJECT`);
  }
  // Rule 5: Low risk + majority approve → APPROVE
  else if (score <= RISK_THRESHOLD_LOW && consensus.approve >= 3) {
    decision = 'APPROVE';
    reasons.push(`RULE: Risk score ${score.toFixed(1)} < ${RISK_THRESHOLD_LOW} and ${consensus.approve} agents approve → APPROVE`);
  }
  // Default: REVIEW (caution)
  else {
    decision = 'REVIEW';
    reasons.push('RULE: Mixed signals or insufficient confidence → REVIEW');
  }
  
  return {
    decision,
    score,
    reasons,
    criticalViolations,
    missingEvidence,
    agentConsensus: consensus,
    policyVersion: POLICY_VERSION,
    timestamp: new Date().toISOString()
  };
}

/**
 * Detect critical violations from agent reports
 */
function detectCriticalViolations(state: InvestigationState): string[] {
  const violations: string[] = [];
  
  // Check each agent's critical findings
  const checkReport = (report: AgentReport | undefined, name: string) => {
    if (!report) return;
    
    // Check for REJECT recommendations with high risk
    if (report.recommendation === 'REJECT' && (report.riskScore ?? 100) > 70) {
      violations.push(`${name}: ${report.reasoning.substring(0, 100)}...`);
    }
    
    // Check evidence for critical issues
    report.evidence.forEach(ev => {
      const value = String(ev.value).toUpperCase();
      if (value.includes('CRITICAL') && ev.type === 'reasoning') {
        violations.push(`${name}: ${ev.value}`);
      }
    });
  };
  
  checkReport(state.marketReport, 'Market');
  checkReport(state.securityReport, 'Security');
  checkReport(state.liquidityReport, 'Liquidity');
  checkReport(state.redteamReport, 'Red-team');
  checkReport(state.simulationReport, 'Simulation');
  
  // Additional critical checks
  if (!state.contractVerified) {
    violations.push('Contract not verified on explorer');
  }
  
  if (state.poolLiquidity !== undefined && state.poolLiquidity < 1000) {
    violations.push(`Extremely low liquidity: $${state.poolLiquidity.toFixed(2)}`);
  }
  
  return violations;
}

/**
 * Detect missing required evidence
 */
function detectMissingEvidence(state: InvestigationState): string[] {
  const missing: string[] = [];
  
  // Required agent reports
  if (!state.marketReport) missing.push('Market analysis');
  if (!state.securityReport) missing.push('Security analysis');
  if (!state.liquidityReport) missing.push('Liquidity analysis');
  if (!state.redteamReport) missing.push('Red-team validation');
  if (!state.simulationReport) missing.push('Simulation analysis');
  if (!state.decisionReport) missing.push('Decision synthesis');
  
  // Required data
  if (state.currentPrice === undefined) missing.push('Current price');
  if (!state.priceHistory || state.priceHistory.length === 0) missing.push('Price history');
  if (state.poolLiquidity === undefined) missing.push('Pool liquidity');
  
  return missing;
}

/**
 * Calculate weighted average risk score
 */
function calculateWeightedRisk(
  state: InvestigationState,
  weights: PolicyWeights
): { score: number; breakdown: Record<string, number> } {
  const risks: Array<{ value: number; weight: number; name: string }> = [];
  
  // Collect risk scores with weights
  if (state.marketReport?.riskScore !== undefined) {
    risks.push({ value: state.marketReport.riskScore, weight: weights.market, name: 'market' });
  }
  if (state.securityReport?.riskScore !== undefined) {
    risks.push({ value: state.securityReport.riskScore, weight: weights.security, name: 'security' });
  }
  if (state.liquidityReport?.riskScore !== undefined) {
    risks.push({ value: state.liquidityReport.riskScore, weight: weights.liquidity, name: 'liquidity' });
  }
  if (state.redteamReport?.riskScore !== undefined) {
    risks.push({ value: state.redteamReport.riskScore, weight: weights.redteam, name: 'redteam' });
  }
  if (state.simulationReport?.riskScore !== undefined) {
    risks.push({ value: state.simulationReport.riskScore, weight: weights.simulation, name: 'simulation' });
  }
  
  // If no risks available, return maximum risk
  if (risks.length === 0) {
    return {
      score: 100,
      breakdown: { market: 100, security: 100, liquidity: 100, redteam: 100, simulation: 100 }
    };
  }
  
  // Normalize weights
  const totalWeight = risks.reduce((sum, r) => sum + r.weight, 0);
  const normalizedRisks = risks.map(r => ({
    ...r,
    normalizedWeight: r.weight / totalWeight
  }));
  
  // Calculate weighted average
  const weightedScore = normalizedRisks.reduce(
    (sum, r) => sum + (r.value * r.normalizedWeight),
    0
  );
  
  // Build breakdown
  const breakdown: Record<string, number> = {
    market: 0,
    security: 0,
    liquidity: 0,
    redteam: 0,
    simulation: 0
  };
  
  normalizedRisks.forEach(r => {
    breakdown[r.name] = r.value;
  });
  
  return {
    score: weightedScore,
    breakdown
  };
}

/**
 * Calculate agent recommendation consensus
 */
function calculateConsensus(state: InvestigationState): {
  approve: number;
  reject: number;
  investigate: number;
} {
  const consensus = { approve: 0, reject: 0, investigate: 0 };
  
  const countRecommendation = (report: AgentReport | undefined) => {
    if (!report) return;
    
    switch (report.recommendation) {
      case 'APPROVE':
        consensus.approve++;
        break;
      case 'REJECT':
        consensus.reject++;
        break;
      case 'INVESTIGATE':
        consensus.investigate++;
        break;
    }
  };
  
  // Count all 6 agents (excluding decision)
  countRecommendation(state.marketReport);
  countRecommendation(state.securityReport);
  countRecommendation(state.liquidityReport);
  countRecommendation(state.redteamReport);
  countRecommendation(state.simulationReport);
  
  return consensus;
}

/**
 * Update policy weights based on agent performance (learning loop)
 */
export function adjustWeights(
  currentWeights: PolicyWeights,
  agentPerformance: Record<string, { brierScore: number; sampleCount: number }>
): PolicyWeights {
  // Agents with Brier < 0.15 (good) get higher weight
  // Agents with Brier > 0.3 (bad) get lower weight
  
  const adjustedWeights = { ...currentWeights };
  
  Object.entries(agentPerformance).forEach(([agent, perf]) => {
    if (perf.sampleCount < 10) return; // Need enough samples
    
    const key = agent as keyof PolicyWeights;
    const currentWeight = adjustedWeights[key];
    
    if (perf.brierScore < 0.15) {
      // Good performance: increase weight by 10%
      const increase = currentWeight * 0.10;
      adjustedWeights[key] = currentWeight + increase;
    } else if (perf.brierScore > 0.3) {
      // Poor performance: decrease weight by 10%
      const decrease = currentWeight * 0.10;
      adjustedWeights[key] = currentWeight - decrease;
    }
  });
  
  // Normalize to sum to 1.0
  const total = Object.values(adjustedWeights).reduce((sum, w) => sum + w, 0);
  Object.keys(adjustedWeights).forEach(key => {
    adjustedWeights[key as keyof PolicyWeights] /= total;
  });
  
  return adjustedWeights;
}
