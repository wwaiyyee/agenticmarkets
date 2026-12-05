/**
 * Security Agent Specialized Model
 * 
 * Risk scoring engine based on contract analysis patterns
 * No GPT-4 - rule-based security classification
 */

export interface SecurityRiskScore {
  overallRisk: number; // 0-100 (higher = riskier)
  recommendation: 'SAFE' | 'CAUTION' | 'DANGER';
  riskFactors: RiskFactor[];
  safetyChecks: SafetyCheck[];
  confidence: number; // 0-100
}

export interface RiskFactor {
  category: 'VERIFICATION' | 'CODE_QUALITY' | 'DEPLOYMENT' | 'FUNCTIONALITY';
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  description: string;
  impact: number; // 0-100
  detected: boolean;
}

export interface SafetyCheck {
  check: string;
  passed: boolean;
  importance: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
}

export interface ContractData {
  isVerified: boolean;
  compiler?: string;
  sourceCode?: string;
  abi?: string;
  contractAge?: number; // days since deployment
  transactionCount?: number;
}

/**
 * Specialized Security Model - Risk Scoring Engine
 * Based on historical patterns of scams and exploits
 */
export class SecurityModel {
  // Risk weights (tuned from historical exploit analysis)
  private readonly riskWeights = {
    unverified: 60,          // Highest risk - can't audit code
    noSourceCode: 40,        // High risk - obfuscated
    recentDeployment: 25,    // Medium - no track record
    lowActivity: 15,         // Low - possible honeypot
    suspiciousFunctions: 50, // High - dangerous patterns
    proxy: 20                // Medium - upgrade risk
  };

  // Known dangerous patterns (from real exploit analysis)
  private readonly dangerousPatterns = [
    'selfdestruct',
    'delegatecall',
    'suicide',
    'assembly',
    'tx.origin',
    'blockhash',
    'transfer(owner)',
    'setOwner',
    'renounceOwnership'
  ];

  // Safe patterns (ERC20/ERC721 standard)
  private readonly safePatterns = [
    'approve',
    'transfer',
    'transferFrom',
    'balanceOf',
    'allowance',
    'totalSupply'
  ];

  /**
   * Analyze contract and generate risk score
   */
  predict(contract: ContractData): SecurityRiskScore {
    const riskFactors: RiskFactor[] = [];
    const safetyChecks: SafetyCheck[] = [];
    let overallRisk = 0;

    // 1. Verification Check (Most Critical)
    const verificationCheck = this.checkVerification(contract);
    safetyChecks.push(verificationCheck);
    if (!verificationCheck.passed) {
      riskFactors.push({
        category: 'VERIFICATION',
        severity: 'CRITICAL',
        description: 'Contract source code is not verified on Etherscan',
        impact: this.riskWeights.unverified,
        detected: true
      });
      overallRisk += this.riskWeights.unverified;
    }

    // 2. Source Code Analysis
    if (contract.sourceCode) {
      const codeRisks = this.analyzeSourceCode(contract.sourceCode);
      riskFactors.push(...codeRisks.risks);
      safetyChecks.push(...codeRisks.checks);
      overallRisk += codeRisks.totalRisk;
    } else if (!contract.isVerified) {
      riskFactors.push({
        category: 'CODE_QUALITY',
        severity: 'HIGH',
        description: 'No source code available for security audit',
        impact: this.riskWeights.noSourceCode,
        detected: true
      });
      overallRisk += this.riskWeights.noSourceCode;
    }

    // 3. Contract Age Check
    if (contract.contractAge !== undefined) {
      const ageCheck = this.checkContractAge(contract.contractAge);
      safetyChecks.push(ageCheck);
      if (!ageCheck.passed) {
        riskFactors.push({
          category: 'DEPLOYMENT',
          severity: 'MEDIUM',
          description: `Contract deployed recently (${contract.contractAge} days old)`,
          impact: this.riskWeights.recentDeployment,
          detected: true
        });
        overallRisk += this.riskWeights.recentDeployment;
      }
    }

    // 4. Activity Check
    if (contract.transactionCount !== undefined) {
      const activityCheck = this.checkActivity(contract.transactionCount);
      safetyChecks.push(activityCheck);
      if (!activityCheck.passed) {
        riskFactors.push({
          category: 'FUNCTIONALITY',
          severity: 'LOW',
          description: `Low transaction activity (${contract.transactionCount} txs)`,
          impact: this.riskWeights.lowActivity,
          detected: true
        });
        overallRisk += this.riskWeights.lowActivity;
      }
    }

    // 5. Compiler Version Check
    if (contract.compiler) {
      const compilerCheck = this.checkCompiler(contract.compiler);
      safetyChecks.push(compilerCheck);
    }

    // Cap risk at 100
    overallRisk = Math.min(100, overallRisk);

    // Determine recommendation
    let recommendation: 'SAFE' | 'CAUTION' | 'DANGER';
    if (overallRisk < 30) {
      recommendation = 'SAFE';
    } else if (overallRisk < 70) {
      recommendation = 'CAUTION';
    } else {
      recommendation = 'DANGER';
    }

    // Confidence based on data availability
    const confidence = this.calculateConfidence(contract);

    return {
      overallRisk: Math.round(overallRisk),
      recommendation,
      riskFactors,
      safetyChecks,
      confidence: Math.round(confidence)
    };
  }

  private checkVerification(contract: ContractData): SafetyCheck {
    return {
      check: 'Contract Source Code Verified',
      passed: contract.isVerified,
      importance: 'CRITICAL'
    };
  }

  private analyzeSourceCode(sourceCode: string): {
    risks: RiskFactor[];
    checks: SafetyCheck[];
    totalRisk: number;
  } {
    const risks: RiskFactor[] = [];
    const checks: SafetyCheck[] = [];
    let totalRisk = 0;

    const lowerCode = sourceCode.toLowerCase();

    // Check for dangerous patterns
    const foundDangerous: string[] = [];
    for (const pattern of this.dangerousPatterns) {
      if (lowerCode.includes(pattern.toLowerCase())) {
        foundDangerous.push(pattern);
      }
    }

    if (foundDangerous.length > 0) {
      const impact = Math.min(this.riskWeights.suspiciousFunctions, foundDangerous.length * 15);
      risks.push({
        category: 'CODE_QUALITY',
        severity: 'HIGH',
        description: `Dangerous patterns detected: ${foundDangerous.join(', ')}`,
        impact,
        detected: true
      });
      totalRisk += impact;
    }

    checks.push({
      check: 'No Dangerous Patterns',
      passed: foundDangerous.length === 0,
      importance: 'HIGH'
    });

    // Check for standard ERC20/ERC721 functions
    const hasStandardFunctions = this.safePatterns.every(pattern => 
      lowerCode.includes(pattern.toLowerCase())
    );

    checks.push({
      check: 'Standard ERC20/ERC721 Functions',
      passed: hasStandardFunctions,
      importance: 'MEDIUM'
    });

    // Check for proxy pattern
    const isProxy = lowerCode.includes('delegatecall') || lowerCode.includes('upgradeable');
    if (isProxy) {
      risks.push({
        category: 'FUNCTIONALITY',
        severity: 'MEDIUM',
        description: 'Contract uses proxy/upgrade pattern (can change logic)',
        impact: this.riskWeights.proxy,
        detected: true
      });
      totalRisk += this.riskWeights.proxy;
    }

    checks.push({
      check: 'Non-Upgradeable Contract',
      passed: !isProxy,
      importance: 'MEDIUM'
    });

    return { risks, checks, totalRisk };
  }

  private checkContractAge(age: number): SafetyCheck {
    // Contracts < 7 days old are risky
    return {
      check: 'Contract Age > 7 Days',
      passed: age >= 7,
      importance: 'MEDIUM'
    };
  }

  private checkActivity(txCount: number): SafetyCheck {
    // Low activity might indicate honeypot
    return {
      check: 'Sufficient Transaction Activity',
      passed: txCount >= 100,
      importance: 'LOW'
    };
  }

  private checkCompiler(compiler: string): SafetyCheck {
    // Check for known vulnerable compiler versions
    const vulnerableVersions = ['0.4.', '0.5.0', '0.5.1', '0.5.2'];
    const isVulnerable = vulnerableVersions.some(v => compiler.includes(v));

    return {
      check: 'Safe Compiler Version',
      passed: !isVulnerable,
      importance: 'LOW'
    };
  }

  private calculateConfidence(contract: ContractData): number {
    let confidence = 50; // Base confidence

    if (contract.isVerified) confidence += 30;
    if (contract.sourceCode) confidence += 20;
    if (contract.contractAge !== undefined) confidence += 10;
    if (contract.transactionCount !== undefined) confidence += 10;

    return Math.min(100, confidence);
  }
}
