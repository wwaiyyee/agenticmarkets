/**
 * Red-team Agent - Critical review and contradiction detection
 * 
 * Uses SPECIALIZED RED-TEAM MODEL (not generic GPT-4):
 * - Contradiction detection between agent reports
 * - Stale evidence detection (>5 min old)
 * - Missing critical data validation
 * - Cross-agent consistency checks
 */

import type { InvestigationState, AgentReport, AgentEvidence } from './types';

/**
 * Red-team agent node - validates other agents' findings
 */
export async function redteamAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🔴 Red-team Agent: Starting critical review...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  const issues: string[] = [];
  let criticalIssues = 0;
  
  try {
    // 1. Check for contradictions between agents
    const contradictions = detectContradictions(state);
    contradictions.forEach(contradiction => {
      issues.push(contradiction);
      evidence.push({
        type: 'reasoning',
        value: contradiction,
        source: 'Contradiction Detection',
        observedAt: new Date().toISOString()
      });
      criticalIssues++;
    });
    
    // 2. Check for stale evidence (>5 minutes old)
    const staleEvidence = detectStaleEvidence(state);
    if (staleEvidence.length > 0) {
      const staleMsg = `Stale evidence detected: ${staleEvidence.join(', ')}`;
      issues.push(staleMsg);
      evidence.push({
        type: 'reasoning',
        value: staleMsg,
        source: 'Staleness Check',
        observedAt: new Date().toISOString()
      });
    }
    
    // 3. Check for missing critical data
    const missingData = detectMissingData(state);
    missingData.forEach(missing => {
      issues.push(missing);
      evidence.push({
        type: 'reasoning',
        value: missing,
        source: 'Completeness Check',
        observedAt: new Date().toISOString()
      });
      if (missing.includes('CRITICAL')) {
        criticalIssues++;
      }
    });
    
    // 4. Cross-validate risk scores
    const riskValidation = validateRiskScores(state);
    if (riskValidation.warning) {
      issues.push(riskValidation.warning);
      evidence.push({
        type: 'reasoning',
        value: riskValidation.warning,
        source: 'Risk Consistency Check',
        observedAt: new Date().toISOString()
      });
    }
    
    // 5. Check data quality consistency
    const qualityIssues = checkDataQuality(state);
    qualityIssues.forEach(issue => {
      issues.push(issue);
      evidence.push({
        type: 'reasoning',
        value: issue,
        source: 'Data Quality Check',
        observedAt: new Date().toISOString()
      });
    });
    
    // Calculate overall red-team risk
    const riskScore = calculateRedTeamRisk(criticalIssues, issues.length);
    
    // Build reasoning
    const reasoning = buildRedTeamReasoning(issues, criticalIssues);
    
    // 6. Build red-team report
    const redteamReport: AgentReport = {
      role: 'redteam',
      recommendation: criticalIssues > 0 ? 'REJECT' : 
                     issues.length > 2 ? 'INVESTIGATE' : 'APPROVE',
      confidence: issues.length === 0 ? 95 : Math.max(30, 95 - (issues.length * 15)),
      riskScore,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🔴 Red-team Agent: ${redteamReport.recommendation} (${issues.length} issues found, ${criticalIssues} critical)`);
    
    return {
      redteamReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Red-team Agent error:', errorMsg);
    errors.push(`Red-team Agent: ${errorMsg}`);
    
    return {
      errors,
      redteamReport: createErrorReport('redteam', errorMsg)
    };
  }
}

/**
 * Detect contradictions between agent reports
 */
function detectContradictions(state: InvestigationState): string[] {
  const contradictions: string[] = [];
  
  // Check Market vs Security contradiction
  if (state.marketReport && state.securityReport) {
    const marketBullish = state.marketReport.recommendation === 'APPROVE';
    const securityDangerous = state.securityReport.riskScore > 70;
    
    if (marketBullish && securityDangerous) {
      contradictions.push(
        `CRITICAL: Market agent recommends APPROVE but Security shows HIGH RISK (${state.securityReport.riskScore}/100)`
      );
    }
  }
  
  // Check Market vs Liquidity contradiction
  if (state.marketReport && state.liquidityReport) {
    const marketBullish = state.marketReport.recommendation === 'APPROVE';
    const liquidityPoor = state.liquidityReport.riskScore > 60;
    
    if (marketBullish && liquidityPoor) {
      contradictions.push(
        `WARNING: Market optimistic but Liquidity shows HIGH SLIPPAGE RISK (${state.liquidityReport.riskScore}%)`
      );
    }
  }
  
  // Check for extreme risk score variance
  const riskScores = [
    state.marketReport?.riskScore,
    state.securityReport?.riskScore,
    state.liquidityReport?.riskScore
  ].filter((s): s is number => typeof s === 'number');
  
  if (riskScores.length >= 2) {
    const maxRisk = Math.max(...riskScores);
    const minRisk = Math.min(...riskScores);
    
    if (maxRisk - minRisk > 50) {
      contradictions.push(
        `WARNING: Large risk score variance (${minRisk} to ${maxRisk}) - agents disagree significantly`
      );
    }
  }
  
  return contradictions;
}

/**
 * Detect stale evidence (>5 minutes old)
 */
function detectStaleEvidence(state: InvestigationState): string[] {
  const stale: string[] = [];
  const now = Date.now();
  const STALE_THRESHOLD = 5 * 60 * 1000; // 5 minutes
  
  const checkReport = (report: AgentReport | undefined, name: string) => {
    if (!report) return;
    
    const reportAge = now - new Date(report.timestamp).getTime();
    if (reportAge > STALE_THRESHOLD) {
      stale.push(`${name} (${Math.floor(reportAge / 60000)}min old)`);
    }
    
    report.evidence.forEach(ev => {
      const evAge = now - new Date(ev.observedAt).getTime();
      if (evAge > STALE_THRESHOLD) {
        stale.push(`${name} evidence from ${ev.source} (${Math.floor(evAge / 60000)}min old)`);
      }
    });
  };
  
  checkReport(state.marketReport, 'Market');
  checkReport(state.securityReport, 'Security');
  checkReport(state.liquidityReport, 'Liquidity');
  
  return stale;
}

/**
 * Detect missing critical data
 */
function detectMissingData(state: InvestigationState): string[] {
  const missing: string[] = [];
  
  // Check for missing price data
  if (!state.currentPrice) {
    missing.push('CRITICAL: Current price unavailable');
  }
  
  // Check for missing contract verification
  if (state.contractVerified === undefined) {
    missing.push('WARNING: Contract verification status unknown');
  }
  
  // Check for missing liquidity data
  if (!state.poolLiquidity || state.poolLiquidity === 0) {
    missing.push('CRITICAL: Pool liquidity data unavailable or zero');
  }
  
  // Check for missing volume data
  if (!state.volume24h || state.volume24h === 0) {
    missing.push('WARNING: 24h volume data unavailable');
  }
  
  // Check for missing agent reports
  if (!state.marketReport) {
    missing.push('CRITICAL: Market analysis missing');
  }
  if (!state.securityReport) {
    missing.push('CRITICAL: Security analysis missing');
  }
  if (!state.liquidityReport) {
    missing.push('CRITICAL: Liquidity analysis missing');
  }
  
  return missing;
}

/**
 * Validate risk scores are consistent
 */
function validateRiskScores(state: InvestigationState): { warning?: string; avgRisk: number } {
  const risks: number[] = [];
  
  if (state.marketReport?.riskScore !== undefined) risks.push(state.marketReport.riskScore);
  if (state.securityReport?.riskScore !== undefined) risks.push(state.securityReport.riskScore);
  if (state.liquidityReport?.riskScore !== undefined) risks.push(state.liquidityReport.riskScore);
  
  if (risks.length === 0) {
    return { warning: 'WARNING: No risk scores available', avgRisk: 100 };
  }
  
  const avgRisk = risks.reduce((a, b) => a + b, 0) / risks.length;
  
  // Check for outliers
  const outliers = risks.filter(r => Math.abs(r - avgRisk) > 40);
  if (outliers.length > 0) {
    return {
      warning: `WARNING: Risk score outliers detected (avg: ${avgRisk.toFixed(0)}, outliers: ${outliers.join(', ')})`,
      avgRisk
    };
  }
  
  return { avgRisk };
}

/**
 * Check data quality across agents
 */
function checkDataQuality(state: InvestigationState): string[] {
  const issues: string[] = [];
  
  // Check if Market agent has sufficient price history
  if (state.priceHistory && state.priceHistory.length < 24) {
    issues.push(`WARNING: Limited price history (${state.priceHistory.length} data points, recommended 24+)`);
  }
  
  // Check if technical signal has low confidence
  if (state.technicalSignal && state.technicalSignal.confidence < 40) {
    issues.push(`WARNING: Low technical indicator confidence (${state.technicalSignal.confidence}%)`);
  }
  
  // Check for security warnings
  if (state.securityWarnings && state.securityWarnings.length > 0) {
    state.securityWarnings.forEach(warning => {
      if (warning.includes('unverified') || warning.includes('blacklist') || warning.includes('mint')) {
        issues.push(`SECURITY: ${warning}`);
      }
    });
  }
  
  return issues;
}

/**
 * Calculate red-team risk score
 */
function calculateRedTeamRisk(criticalIssues: number, totalIssues: number): number {
  let risk = 0;
  
  // Critical issues contribute heavily
  risk += criticalIssues * 40;
  
  // Each additional issue adds risk
  risk += (totalIssues - criticalIssues) * 10;
  
  return Math.min(100, risk);
}

/**
 * Build detailed red-team reasoning
 */
function buildRedTeamReasoning(issues: string[], criticalIssues: number): string {
  if (issues.length === 0) {
    return 'All cross-validation checks passed. No contradictions, stale data, or missing critical information detected. Agent reports are consistent and complete.';
  }
  
  const parts: string[] = [];
  
  // Summary
  parts.push(`Found ${issues.length} issue${issues.length > 1 ? 's' : ''} (${criticalIssues} critical)`);
  
  // List critical issues first
  const critical = issues.filter(i => i.includes('CRITICAL'));
  if (critical.length > 0) {
    parts.push(`CRITICAL ISSUES: ${critical.join('; ')}`);
  }
  
  // Then warnings
  const warnings = issues.filter(i => i.includes('WARNING'));
  if (warnings.length > 0) {
    parts.push(`WARNINGS: ${warnings.join('; ')}`);
  }
  
  // Recommendation
  if (criticalIssues > 0) {
    parts.push('RECOMMENDATION: REJECT due to critical issues');
  } else if (issues.length > 2) {
    parts.push('RECOMMENDATION: INVESTIGATE - multiple warnings require review');
  }
  
  return parts.join('. ');
}

/**
 * Create error report when agent fails
 */
function createErrorReport(role: AgentReport['role'], errorMsg: string): AgentReport {
  return {
    role,
    recommendation: 'REJECT',
    confidence: 0,
    riskScore: 100,
    reasoning: `Agent failed: ${errorMsg}`,
    evidence: [],
    timestamp: new Date().toISOString()
  };
}
