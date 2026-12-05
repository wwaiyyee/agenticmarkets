/**
 * Decision Agent - Final recommendation based on all agent reports
 * 
 * Uses SPECIALIZED DECISION MODEL (not generic GPT-4):
 * - Multi-criteria decision analysis (MCDA)
 * - Fuzzy logic decision engine
 * - Weighted ensemble voting
 */

import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { DecisionModel, type AgentInputs } from '../models/decision-model';

/**
 * Decision agent node - makes final recommendation
 */
export async function decisionAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🔵 Decision Agent: Synthesizing reports...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  
  try {
    // 1. Collect all reports
    const { marketReport, securityReport, liquidityReport } = state;
    
    if (!marketReport || !securityReport || !liquidityReport) {
      return {
        errors: [...errors, 'Decision Agent: Missing required reports'],
        decisionReport: createErrorReport('decision', 'Missing required agent reports')
      };
    }
    
    // 2. Prepare inputs for decision model
    const inputs: AgentInputs = {
      market: {
        action: marketReport.recommendation === 'APPROVE' ? 'BUY' : 
                marketReport.recommendation === 'REJECT' ? 'SELL' : 'HOLD',
        confidence: marketReport.confidence,
        momentum: state.technicalSignal?.rsi ? (state.technicalSignal.rsi - 50) : 0,
        volatility: 50 // Default
      },
      security: {
        recommendation: securityReport.riskScore < 30 ? 'SAFE' :
                       securityReport.riskScore < 70 ? 'CAUTION' : 'DANGER',
        overallRisk: securityReport.riskScore,
        confidence: securityReport.confidence
      },
      liquidity: {
        liquidityRating: state.poolLiquidity && state.poolLiquidity > 10_000_000 ? 'EXCELLENT' :
                        state.poolLiquidity && state.poolLiquidity > 1_000_000 ? 'GOOD' :
                        state.poolLiquidity && state.poolLiquidity > 100_000 ? 'FAIR' :
                        state.poolLiquidity && state.poolLiquidity > 10_000 ? 'POOR' : 'CRITICAL',
        slippageRisk: liquidityReport.riskScore,
        confidence: liquidityReport.confidence
      }
    };
    
    // 3. Use SPECIALIZED DECISION MODEL (not GPT-4)
    const model = new DecisionModel();
    const decision = model.decide(inputs);
    
    // 4. Add evidence from decision model
    evidence.push({
      type: 'reasoning',
      value: `Scores: M${decision.scores.marketScore} S${decision.scores.securityScore} L${decision.scores.liquidityScore}`,
      source: 'Decision Model',
      observedAt: new Date().toISOString()
    });
    
    decision.criticalIssues.forEach(issue => {
      evidence.push({
        type: 'reasoning',
        value: issue,
        source: 'Critical Issue Detection',
        observedAt: new Date().toISOString()
      });
    });
    
    // Build detailed reasoning
    const reasoning = decision.reasoning.join(' | ');
    
    // 5. Build decision report
    const decisionReport: AgentReport = {
      role: 'decision',
      recommendation: decision.finalDecision,
      confidence: decision.confidence,
      riskScore: decision.overallRisk,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🔵 Decision Agent: FINAL DECISION = ${decision.finalDecision}`);
    console.log(`   Risk: ${decision.overallRisk}/100 | Confidence: ${decision.confidence}%`);
    console.log(`   Scores: Market ${decision.scores.marketScore}, Security ${decision.scores.securityScore}, Liquidity ${decision.scores.liquidityScore}`);
    
    if (decision.criticalIssues.length > 0) {
      console.log(`   ⚠️ Critical Issues: ${decision.criticalIssues.length}`);
    }
    
    return {
      decisionReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Decision Agent error:', errorMsg);
    errors.push(`Decision Agent: ${errorMsg}`);
    
    return {
      errors,
      decisionReport: createErrorReport('decision', errorMsg)
    };
  }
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
