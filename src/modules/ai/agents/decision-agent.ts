/**
 * Decision Agent - Final recommendation based on all agent reports
 * 
 * Synthesizes:
 * - Market Agent report
 * - Security Agent report
 * - Liquidity Agent report
 * 
 * Uses GPT-4 for final reasoning and decision
 */

import { ChatOpenAI } from '@langchain/openai';
import type { InvestigationState, AgentReport, AgentEvidence } from './types';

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
    
    // 2. Calculate weighted risk score
    const weights = {
      market: 0.35,
      security: 0.40, // Security is most important
      liquidity: 0.25
    };
    
    const weightedRisk = 
      marketReport.riskScore * weights.market +
      securityReport.riskScore * weights.security +
      liquidityReport.riskScore * weights.liquidity;
    
    // 3. Calculate weighted confidence
    const weightedConfidence = 
      marketReport.confidence * weights.market +
      securityReport.confidence * weights.security +
      liquidityReport.confidence * weights.liquidity;
    
    // 4. Add summary evidence
    evidence.push({
      type: 'reasoning',
      value: `Market: ${marketReport.recommendation} (${marketReport.confidence}%)`,
      source: 'Market Agent',
      observedAt: marketReport.timestamp
    });
    
    evidence.push({
      type: 'reasoning',
      value: `Security: ${securityReport.recommendation} (risk ${securityReport.riskScore}/100)`,
      source: 'Security Agent',
      observedAt: securityReport.timestamp
    });
    
    evidence.push({
      type: 'reasoning',
      value: `Liquidity: ${liquidityReport.recommendation} (TVL $${state.poolLiquidity?.toLocaleString() || 'N/A'})`,
      source: 'Liquidity Agent',
      observedAt: liquidityReport.timestamp
    });
    
    // 5. Use GPT-4 for final synthesis
    const llm = new ChatOpenAI({
      modelName: 'gpt-4',
      temperature: 0.1, // Very low temperature for final decision
      openAIApiKey: process.env.OPENAI_API_KEY
    });
    
    const prompt = `You are the final decision-maker in a DeFi trade investigation system. Synthesize these agent reports into a final recommendation:

TOKEN: ${state.tokenSymbol} (${state.tokenAddress})
CURRENT PRICE: $${state.currentPrice || 'N/A'}

MARKET AGENT:
Recommendation: ${marketReport.recommendation}
Confidence: ${marketReport.confidence}%
Risk Score: ${marketReport.riskScore}/100
Reasoning: ${marketReport.reasoning}

SECURITY AGENT:
Recommendation: ${securityReport.recommendation}
Confidence: ${securityReport.confidence}%
Risk Score: ${securityReport.riskScore}/100
Reasoning: ${securityReport.reasoning}

LIQUIDITY AGENT:
Recommendation: ${liquidityReport.recommendation}
Confidence: ${liquidityReport.confidence}%
Risk Score: ${liquidityReport.riskScore}/100
Reasoning: ${liquidityReport.reasoning}

WEIGHTED METRICS:
Overall Risk Score: ${weightedRisk.toFixed(1)}/100
Overall Confidence: ${weightedConfidence.toFixed(1)}%

Provide your final decision (2-3 sentences):
1. Overall recommendation (APPROVE / REJECT / NEEDS MORE INVESTIGATION)
2. Key deciding factors
3. Any critical warnings or caveats

Be conservative. If ANY agent shows high risk (>70), lean toward REJECT or further investigation.`;

    const response = await llm.invoke(prompt);
    const reasoning = typeof response.content === 'string' 
      ? response.content 
      : JSON.stringify(response.content);
    
    // 6. Determine final recommendation
    // Conservative logic: reject if any major red flags
    let finalRecommendation: AgentReport['recommendation'];
    
    if (weightedRisk > 70) {
      finalRecommendation = 'REJECT';
    } else if (weightedRisk > 50 || weightedConfidence < 60) {
      finalRecommendation = 'INVESTIGATE';
    } else if (
      securityReport.recommendation === 'REJECT' ||
      securityReport.riskScore > 70
    ) {
      finalRecommendation = 'REJECT'; // Security veto power
    } else if (
      marketReport.recommendation === 'APPROVE' &&
      securityReport.riskScore < 50 &&
      liquidityReport.riskScore < 50
    ) {
      finalRecommendation = 'APPROVE';
    } else {
      finalRecommendation = 'INVESTIGATE';
    }
    
    // 7. Build decision report
    const decisionReport: AgentReport = {
      role: 'decision',
      recommendation: finalRecommendation,
      confidence: Math.round(weightedConfidence),
      riskScore: Math.round(weightedRisk),
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🔵 Decision Agent: FINAL DECISION = ${finalRecommendation}`);
    console.log(`   Risk: ${decisionReport.riskScore}/100 | Confidence: ${decisionReport.confidence}%`);
    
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
