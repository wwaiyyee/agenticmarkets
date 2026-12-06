/**
 * Decision Agent Specialized Model
 * 
 * Multi-criteria decision making using fuzzy logic
 * No GPT-4 - mathematical decision theory
 */

export interface DecisionResult {
  finalDecision: 'APPROVE' | 'REJECT' | 'INVESTIGATE';
  confidence: number; // 0-100
  overallRisk: number; // 0-100
  scores: DecisionScores;
  reasoning: string[];
  criticalIssues: string[];
  recommendations: string[];
}

export interface DecisionScores {
  marketScore: number; // 0-100 (higher = bullish)
  securityScore: number; // 0-100 (higher = safer)
  liquidityScore: number; // 0-100 (higher = better)
  weightedScore: number; // 0-100
}

export interface AgentInputs {
  market: {
    action: 'BUY' | 'SELL' | 'HOLD';
    confidence: number;
    momentum: number;
    volatility: number;
  };
  security: {
    recommendation: 'SAFE' | 'CAUTION' | 'DANGER';
    overallRisk: number;
    confidence: number;
  };
  liquidity: {
    liquidityRating: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR' | 'CRITICAL';
    slippageRisk: number;
    confidence: number;
  };
}

/**
 * Specialized Decision Model - Fuzzy Logic Decision Engine
 * Uses multi-criteria decision analysis (MCDA)
 */
export class DecisionModel {
  // Weights for different criteria (must sum to 1.0)
  private readonly weights = {
    security: 0.45,  // Security is MOST important (veto power)
    market: 0.30,    // Market opportunity
    liquidity: 0.25  // Execution feasibility
  };

  // Decision thresholds
  private readonly thresholds = {
    approve: 70,      // Score >= 70 = APPROVE
    investigate: 40,  // Score 40-70 = INVESTIGATE
    reject: 40,       // Score < 40 = REJECT
    criticalRisk: 80, // Any risk >= 80 = auto-reject
    minConfidence: 50 // Minimum confidence to approve
  };

  /**
   * Make final decision using multi-criteria analysis
   */
  decide(inputs: AgentInputs): DecisionResult {
    const reasoning: string[] = [];
    const criticalIssues: string[] = [];
    const recommendations: string[] = [];

    // Convert inputs to normalized scores (0-100, higher = better)
    const marketScore = this.calculateMarketScore(inputs.market);
    const securityScore = this.calculateSecurityScore(inputs.security);
    const liquidityScore = this.calculateLiquidityScore(inputs.liquidity);

    reasoning.push(`Market Score: ${marketScore}/100 (${inputs.market.action})`);
    reasoning.push(`Security Score: ${securityScore}/100 (${inputs.security.recommendation})`);
    reasoning.push(`Liquidity Score: ${liquidityScore}/100 (${inputs.liquidity.liquidityRating})`);

    // Calculate weighted score
    const weightedScore = 
      marketScore * this.weights.market +
      securityScore * this.weights.security +
      liquidityScore * this.weights.liquidity;

    reasoning.push(`Weighted Score: ${weightedScore.toFixed(1)}/100`);

    // Calculate overall risk (inverse of scores)
    const overallRisk = 100 - weightedScore;

    // Calculate confidence (average of agent confidences)
    const avgConfidence = (
      inputs.market.confidence +
      inputs.security.confidence +
      inputs.liquidity.confidence
    ) / 3;

    // Check for critical issues (veto conditions)
    const hasCriticalIssues = this.checkCriticalIssues(
      inputs,
      criticalIssues,
      recommendations
    );

    // Apply decision logic with fuzzy rules
    let finalDecision: DecisionResult['finalDecision'];

    if (hasCriticalIssues) {
      // Rule 1: Critical security issues = AUTO REJECT
      finalDecision = 'REJECT';
      reasoning.push('⚠️ Critical security issues detected');
    } else if (inputs.security.recommendation === 'DANGER') {
      // Rule 2: Security veto power
      finalDecision = 'REJECT';
      reasoning.push('🛑 Security agent vetoed (DANGER rating)');
    } else if (weightedScore >= this.thresholds.approve && avgConfidence >= this.thresholds.minConfidence) {
      // Rule 3: High score + high confidence = APPROVE
      finalDecision = 'APPROVE';
      reasoning.push('✅ All criteria met for approval');
    } else if (weightedScore < this.thresholds.reject) {
      // Rule 4: Low score = REJECT
      finalDecision = 'REJECT';
      reasoning.push('❌ Overall score below rejection threshold');
    } else if (inputs.market.action === 'SELL') {
      // Rule 5: Market recommends SELL = REJECT trade
      finalDecision = 'REJECT';
      reasoning.push('📉 Market conditions unfavorable (SELL signal)');
    } else if (inputs.liquidity.liquidityRating === 'CRITICAL' || inputs.liquidity.liquidityRating === 'POOR') {
      // Rule 6: Critical liquidity = REJECT or INVESTIGATE
      if (inputs.liquidity.slippageRisk > 70) {
        finalDecision = 'REJECT';
        reasoning.push('💧 Liquidity too low for safe execution');
      } else {
        finalDecision = 'INVESTIGATE';
        reasoning.push('⚠️ Liquidity concerns require review');
      }
    } else {
      // Rule 7: Default to INVESTIGATE for uncertain cases
      finalDecision = 'INVESTIGATE';
      reasoning.push('🔍 Mixed signals, requires human review');
    }

    // Add specific recommendations
    this.generateRecommendations(inputs, finalDecision, recommendations);

    const scores: DecisionScores = {
      marketScore: Math.round(marketScore),
      securityScore: Math.round(securityScore),
      liquidityScore: Math.round(liquidityScore),
      weightedScore: Math.round(weightedScore)
    };

    return {
      finalDecision,
      confidence: Math.round(avgConfidence),
      overallRisk: Math.round(overallRisk),
      scores,
      reasoning,
      criticalIssues,
      recommendations
    };
  }

  /**
   * Convert market agent output to 0-100 score
   */
  private calculateMarketScore(market: AgentInputs['market']): number {
    let score = 50; // Neutral baseline

    // Action contribution
    if (market.action === 'BUY') {
      score += 30;
    } else if (market.action === 'SELL') {
      score -= 30;
    }

    // Confidence contribution (±20)
    score += (market.confidence - 50) * 0.4;

    // Momentum contribution (±10)
    score += market.momentum * 0.1;

    // Volatility penalty (high volatility = riskier)
    score -= market.volatility * 0.1;

    return Math.max(0, Math.min(100, score));
  }

  /**
   * Convert security agent output to 0-100 score
   */
  private calculateSecurityScore(security: AgentInputs['security']): number {
    // Inverse of risk (high risk = low score)
    let score = 100 - security.overallRisk;

    // Recommendation adjustment
    if (security.recommendation === 'SAFE') {
      score = Math.max(score, 80); // Minimum 80 for SAFE
    } else if (security.recommendation === 'DANGER') {
      score = Math.min(score, 20); // Maximum 20 for DANGER
    }

    // Confidence adjustment
    score = score * (security.confidence / 100);

    return Math.max(0, Math.min(100, score));
  }

  /**
   * Convert liquidity agent output to 0-100 score
   */
  private calculateLiquidityScore(liquidity: AgentInputs['liquidity']): number {
    // Base score from rating
    const ratingScores = {
      EXCELLENT: 95,
      GOOD: 80,
      FAIR: 60,
      POOR: 35,
      CRITICAL: 10
    };

    let score = ratingScores[liquidity.liquidityRating];

    // Slippage risk penalty
    score -= liquidity.slippageRisk * 0.3;

    // Confidence adjustment
    score = score * (liquidity.confidence / 100);

    return Math.max(0, Math.min(100, score));
  }

  /**
   * Check for critical issues that trigger automatic rejection
   */
  private checkCriticalIssues(
    inputs: AgentInputs,
    criticalIssues: string[],
    recommendations: string[]
  ): boolean {
    let hasCritical = false;

    // Critical: Unverified contract with high security risk
    if (inputs.security.overallRisk >= this.thresholds.criticalRisk) {
      criticalIssues.push('CRITICAL: Security risk exceeds acceptable threshold');
      recommendations.push('Do NOT execute - wait for security audit');
      hasCritical = true;
    }

    // Critical: Extreme slippage risk
    if (inputs.liquidity.slippageRisk >= 90) {
      criticalIssues.push('CRITICAL: Slippage risk extremely high');
      recommendations.push('Do NOT execute - insufficient liquidity');
      hasCritical = true;
    }

    // Critical: Low confidence across all agents
    const avgConfidence = (
      inputs.market.confidence +
      inputs.security.confidence +
      inputs.liquidity.confidence
    ) / 3;

    if (avgConfidence < 30) {
      criticalIssues.push('CRITICAL: Very low confidence in analysis');
      recommendations.push('Insufficient data - wait for better conditions');
      hasCritical = true;
    }

    return hasCritical;
  }

  /**
   * Generate specific recommendations based on inputs
   */
  private generateRecommendations(
    inputs: AgentInputs,
    decision: DecisionResult['finalDecision'],
    recommendations: string[]
  ): void {
    if (decision === 'APPROVE') {
      if (inputs.liquidity.slippageRisk > 20) {
        recommendations.push('Consider splitting trade into smaller chunks');
      }
      if (inputs.market.volatility > 60) {
        recommendations.push('High volatility - use limit orders');
      }
      recommendations.push('Execute within recommended trade size limits');
    }

    if (decision === 'INVESTIGATE') {
      if (inputs.security.overallRisk > 50) {
        recommendations.push('Request manual security audit');
      }
      if (inputs.market.action === 'HOLD') {
        recommendations.push('Wait for clearer market signals');
      }
      if (inputs.liquidity.liquidityRating === 'FAIR') {
        recommendations.push('Monitor liquidity depth before executing');
      }
    }

    if (decision === 'REJECT') {
      if (inputs.security.recommendation === 'DANGER') {
        recommendations.push('Do not trade - possible scam/exploit risk');
      }
      if (inputs.market.action === 'SELL') {
        recommendations.push('Bearish market conditions - avoid entry');
      }
      if (inputs.liquidity.liquidityRating === 'CRITICAL') {
        recommendations.push('Liquidity too low - risk of significant losses');
      }
    }
  }
}
