/**
 * Security Agent - Analyzes contract security and vulnerabilities
 * 
 * Uses SPECIALIZED SECURITY MODEL (not generic GPT-4):
 * - Etherscan contract verification check
 * - Pattern-based risk scoring engine
 * - Historical exploit pattern matching
 */

import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { analyzeContract } from '../tools/contract-tools';
import { SecurityModel, type ContractData } from '../models/security-model';

/**
 * Security agent node - analyzes contract security
 */
export async function securityAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🟡 Security Agent: Starting analysis...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  
  try {
    // 1. Analyze contract on Etherscan
    const contractAnalysis = await analyzeContract(state.tokenAddress, state.chainId);
    
    if (!contractAnalysis.success) {
      // API key missing or other error - still provide analysis but note limitation
      evidence.push({
        type: 'contract',
        value: 'Unable to verify contract',
        source: 'Etherscan API',
        observedAt: new Date().toISOString()
      });
      
      console.warn('⚠️  Security Agent: Contract verification unavailable');
    } else {
      evidence.push({
        type: 'contract',
        value: contractAnalysis.isVerified ? 'Verified' : 'Unverified',
        source: 'Etherscan',
        observedAt: new Date().toISOString()
      });
      
      if (contractAnalysis.compilerVersion) {
        evidence.push({
          type: 'contract',
          value: contractAnalysis.compilerVersion,
          source: 'Solidity Compiler',
          observedAt: new Date().toISOString()
        });
      }
    }
    
    // 2. Use SPECIALIZED SECURITY MODEL (not GPT-4)
    const model = new SecurityModel();
    const contractData: ContractData = {
      isVerified: contractAnalysis.isVerified,
      compiler: contractAnalysis.compilerVersion,
      sourceCode: undefined, // Would need full source from Etherscan API
      abi: undefined,
      contractAge: undefined, // Would need deployment timestamp
      transactionCount: undefined // Would need tx count from Etherscan
    };
    
    const riskScore = model.predict(contractData);
    
    // Add risk factors to evidence
    riskScore.riskFactors.forEach(factor => {
      if (factor.detected) {
        evidence.push({
          type: 'contract',
          value: `${factor.severity}: ${factor.description}`,
          source: 'Security Model',
          observedAt: new Date().toISOString()
        });
      }
    });
    
    // Build reasoning from model output
    const reasoning = buildSecurityReasoning(riskScore, contractAnalysis);
    
    // 3. Build security report
    const securityReport: AgentReport = {
      role: 'security',
      recommendation: riskScore.recommendation === 'SAFE' ? 'APPROVE' : 
                     riskScore.recommendation === 'DANGER' ? 'REJECT' : 'INVESTIGATE',
      confidence: riskScore.confidence,
      riskScore: riskScore.overallRisk,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🟡 Security Agent: ${securityReport.recommendation} (risk: ${riskScore.overallRisk}/100, ${riskScore.recommendation})`);
    
    return {
      contractVerified: contractAnalysis.isVerified,
      securityWarnings: contractAnalysis.warnings,
      securityReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Security Agent error:', errorMsg);
    errors.push(`Security Agent: ${errorMsg}`);
    
    return {
      errors,
      securityReport: createErrorReport('security', errorMsg)
    };
  }
}

/**
 * Build detailed security reasoning from model output
 */
function buildSecurityReasoning(
  riskScore: ReturnType<SecurityModel['predict']>,
  contractAnalysis: Awaited<ReturnType<typeof analyzeContract>>
): string {
  const parts: string[] = [];
  
  // Verification status
  if (contractAnalysis.isVerified) {
    parts.push('Contract source code verified on Etherscan');
  } else {
    parts.push('⚠️ Contract NOT verified - cannot audit source code');
  }
  
  // Risk assessment
  parts.push(`Overall Security: ${riskScore.recommendation} (risk score: ${riskScore.overallRisk}/100)`);
  
  // Critical issues
  const criticalIssues = riskScore.riskFactors.filter(r => r.severity === 'CRITICAL' && r.detected);
  if (criticalIssues.length > 0) {
    parts.push(`CRITICAL ISSUES: ${criticalIssues.map(r => r.description).join('; ')}`);
  }
  
  // Safety checks passed
  const passedChecks = riskScore.safetyChecks.filter(c => c.passed && c.importance === 'CRITICAL').length;
  const totalCriticalChecks = riskScore.safetyChecks.filter(c => c.importance === 'CRITICAL').length;
  parts.push(`Passed ${passedChecks}/${totalCriticalChecks} critical safety checks`);
  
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
