/**
 * Security Agent - Analyzes contract security and vulnerabilities
 * 
 * Uses:
 * - Etherscan contract verification check
 * - GPT-4 for security reasoning
 */

import { ChatOpenAI } from '@langchain/openai';
import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { analyzeContract } from '../tools/contract-tools';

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
    
    // 2. Use GPT-4 to assess security risk
    const llm = new ChatOpenAI({
      modelName: 'gpt-4',
      temperature: 0.2, // Lower temperature for security analysis
      openAIApiKey: process.env.OPENAI_API_KEY
    });
    
    const verificationStatus = contractAnalysis.success 
      ? (contractAnalysis.isVerified ? 'VERIFIED' : 'UNVERIFIED')
      : 'UNKNOWN';
    
    const prompt = `You are a smart contract security analyst. Analyze the security of this token:

Token Address: ${state.tokenAddress}
Chain ID: ${state.chainId}
Contract Verification: ${verificationStatus}
${contractAnalysis.compilerVersion ? `Compiler: ${contractAnalysis.compilerVersion}` : ''}
${contractAnalysis.warnings.length > 0 ? `Warnings: ${contractAnalysis.warnings.join(', ')}` : ''}

Provide a concise security assessment (2-3 sentences):
1. Contract verification status and what it means
2. Key security risks or concerns
3. Overall security rating (Low Risk / Medium Risk / High Risk / Critical Risk)

Be direct and conservative. If verification is unavailable, note that as a limitation.`;

    const response = await llm.invoke(prompt);
    const reasoning = typeof response.content === 'string' 
      ? response.content 
      : JSON.stringify(response.content);
    
    // 3. Calculate security risk score
    const riskScore = calculateSecurityRisk(contractAnalysis, verificationStatus);
    
    // 4. Build security report
    const securityReport: AgentReport = {
      role: 'security',
      recommendation: riskScore < 40 ? 'APPROVE' : riskScore < 70 ? 'INVESTIGATE' : 'REJECT',
      confidence: contractAnalysis.success ? 80 : 50, // Lower confidence if we can't verify
      riskScore,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🟡 Security Agent: ${securityReport.recommendation} (risk: ${riskScore}/100)`);
    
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
 * Calculate security risk score (0-100, higher = riskier)
 */
function calculateSecurityRisk(
  analysis: Awaited<ReturnType<typeof analyzeContract>>,
  verificationStatus: string
): number {
  let risk = 30; // Start with low-moderate risk
  
  // Verification status
  if (verificationStatus === 'UNVERIFIED') {
    risk += 40; // Major risk flag
  } else if (verificationStatus === 'UNKNOWN') {
    risk += 20; // Can't verify, moderate risk
  }
  
  // Warnings
  risk += analysis.warnings.length * 10;
  
  // Optimization disabled can be a red flag
  if (analysis.isOptimized === false) {
    risk += 10;
  }
  
  return Math.min(100, Math.max(0, risk));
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
