/**
 * Simulation Agent - Downside risk and worst-case scenario modeling
 * 
 * Uses SPECIALIZED SIMULATION MODEL (not generic GPT-4):
 * - Price drop scenarios (5%, 10%, 20%)
 * - Slippage scenarios (normal, high, extreme)
 * - Gas spike scenarios
 * - Maximum loss calculations using deterministic math
 */

import type { InvestigationState, AgentReport, AgentEvidence } from './types';

interface ScenarioResult {
  name: string;
  description: string;
  likelihood: 'HIGH' | 'MEDIUM' | 'LOW';
  potentialLoss: number;
  potentialLossPercent: number;
  impact: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
}

/**
 * Simulation agent node - models downside scenarios
 */
export async function simulationAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🟣 Simulation Agent: Starting scenario analysis...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  
  try {
    // Use current price or fallback to $1 for simulation
    const basePrice = state.currentPrice || 1;
    const tradeAmount = 1000; // Default $1000 trade for simulation
    
    // 1. Run price drop scenarios
    const priceDropScenarios = simulatePriceDrops(basePrice, tradeAmount, state);
    priceDropScenarios.forEach(scenario => {
      evidence.push({
        type: 'simulation',
        value: `${scenario.name}: ${scenario.potentialLossPercent.toFixed(1)}% loss ($${scenario.potentialLoss.toFixed(2)})`,
        source: 'Price Drop Simulation',
        observedAt: new Date().toISOString()
      });
    });
    
    // 2. Run slippage scenarios
    const slippageScenarios = simulateSlippage(tradeAmount, state);
    slippageScenarios.forEach(scenario => {
      evidence.push({
        type: 'simulation',
        value: `${scenario.name}: ${scenario.potentialLossPercent.toFixed(1)}% loss ($${scenario.potentialLoss.toFixed(2)})`,
        source: 'Slippage Simulation',
        observedAt: new Date().toISOString()
      });
    });
    
    // 3. Run gas spike scenario
    const gasScenario = simulateGasSpike(tradeAmount);
    evidence.push({
      type: 'simulation',
      value: `Gas spike: ${gasScenario.potentialLossPercent.toFixed(1)}% loss ($${gasScenario.potentialLoss.toFixed(2)})`,
      source: 'Gas Cost Simulation',
      observedAt: new Date().toISOString()
    });
    
    // 4. Calculate maximum possible loss
    const allScenarios = [...priceDropScenarios, ...slippageScenarios, gasScenario];
    const maxLoss = Math.max(...allScenarios.map(s => s.potentialLoss));
    const maxLossPercent = (maxLoss / tradeAmount) * 100;
    
    evidence.push({
      type: 'simulation',
      value: `Maximum potential loss: $${maxLoss.toFixed(2)} (${maxLossPercent.toFixed(1)}%)`,
      source: 'Worst Case Analysis',
      observedAt: new Date().toISOString()
    });
    
    // 5. Count critical and high impact scenarios
    const criticalScenarios = allScenarios.filter(s => s.impact === 'CRITICAL');
    const highImpactScenarios = allScenarios.filter(s => s.impact === 'HIGH');
    
    // Calculate risk score based on scenarios
    const riskScore = calculateSimulationRisk(allScenarios, maxLossPercent);
    
    // Build reasoning
    const reasoning = buildSimulationReasoning(allScenarios, maxLoss, maxLossPercent, criticalScenarios.length);
    
    // 6. Build simulation report
    const simulationReport: AgentReport = {
      role: 'simulation',
      recommendation: criticalScenarios.length > 0 ? 'REJECT' :
                     highImpactScenarios.length > 2 ? 'INVESTIGATE' : 'APPROVE',
      confidence: Math.max(50, 90 - (criticalScenarios.length * 20) - (highImpactScenarios.length * 10)),
      riskScore,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🟣 Simulation Agent: ${simulationReport.recommendation} (max loss: ${maxLossPercent.toFixed(1)}%, ${criticalScenarios.length} critical scenarios)`);
    
    return {
      simulationReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Simulation Agent error:', errorMsg);
    errors.push(`Simulation Agent: ${errorMsg}`);
    
    return {
      errors,
      simulationReport: createErrorReport('simulation', errorMsg)
    };
  }
}

/**
 * Simulate price drop scenarios
 */
function simulatePriceDrops(
  basePrice: number,
  tradeAmount: number,
  state: InvestigationState
): ScenarioResult[] {
  const scenarios: ScenarioResult[] = [];
  
  // Get volatility for likelihood assessment
  const volatility = state.technicalSignal ? 
    (state.marketReport?.riskScore || 50) : 50;
  
  // Scenario 1: 5% price drop (common)
  const drop5Percent = tradeAmount * 0.05;
  scenarios.push({
    name: '5% Price Drop',
    description: 'Token price drops 5% during transaction execution',
    likelihood: volatility > 60 ? 'HIGH' : 'MEDIUM',
    potentialLoss: drop5Percent,
    potentialLossPercent: 5,
    impact: 'LOW'
  });
  
  // Scenario 2: 10% price drop (moderate)
  const drop10Percent = tradeAmount * 0.10;
  scenarios.push({
    name: '10% Price Drop',
    description: 'Significant price movement against position',
    likelihood: volatility > 70 ? 'MEDIUM' : 'LOW',
    potentialLoss: drop10Percent,
    potentialLossPercent: 10,
    impact: volatility > 70 ? 'HIGH' : 'MEDIUM'
  });
  
  // Scenario 3: 20% price drop (severe)
  const drop20Percent = tradeAmount * 0.20;
  scenarios.push({
    name: '20% Price Drop',
    description: 'Flash crash or manipulation event',
    likelihood: 'LOW',
    potentialLoss: drop20Percent,
    potentialLossPercent: 20,
    impact: 'CRITICAL'
  });
  
  return scenarios;
}

/**
 * Simulate slippage scenarios
 */
function simulateSlippage(
  tradeAmount: number,
  state: InvestigationState
): ScenarioResult[] {
  const scenarios: ScenarioResult[] = [];
  
  // Get actual slippage risk from liquidity report
  const baseSlippage = state.liquidityReport?.riskScore || 10;
  
  // Scenario 1: Normal slippage
  const normalSlippage = (baseSlippage / 100) * tradeAmount;
  scenarios.push({
    name: 'Normal Slippage',
    description: `Expected slippage based on pool liquidity (${baseSlippage}%)`,
    likelihood: 'HIGH',
    potentialLoss: normalSlippage,
    potentialLossPercent: baseSlippage,
    impact: baseSlippage > 5 ? 'HIGH' : baseSlippage > 2 ? 'MEDIUM' : 'LOW'
  });
  
  // Scenario 2: High slippage (2x normal)
  const highSlippage = normalSlippage * 2;
  const highSlippagePercent = baseSlippage * 2;
  scenarios.push({
    name: 'High Slippage',
    description: 'Front-running or concurrent large trades',
    likelihood: baseSlippage > 5 ? 'MEDIUM' : 'LOW',
    potentialLoss: highSlippage,
    potentialLossPercent: highSlippagePercent,
    impact: highSlippagePercent > 10 ? 'CRITICAL' : 'HIGH'
  });
  
  // Scenario 3: Extreme slippage (5x normal)
  const extremeSlippage = normalSlippage * 5;
  const extremeSlippagePercent = baseSlippage * 5;
  scenarios.push({
    name: 'Extreme Slippage',
    description: 'Liquidity crisis or sandwich attack',
    likelihood: 'LOW',
    potentialLoss: Math.min(extremeSlippage, tradeAmount * 0.5), // Cap at 50%
    potentialLossPercent: Math.min(extremeSlippagePercent, 50),
    impact: 'CRITICAL'
  });
  
  return scenarios;
}

/**
 * Simulate gas spike scenario
 */
function simulateGasSpike(tradeAmount: number): ScenarioResult {
  // Estimate gas cost spike (network congestion)
  // Normal gas: ~$10-20, spike: $50-200
  const normalGas = 15;
  const spikeGas = 100;
  const extraCost = spikeGas - normalGas;
  const percentOfTrade = (extraCost / tradeAmount) * 100;
  
  return {
    name: 'Gas Spike',
    description: 'Network congestion causes gas fees to spike 5-10x',
    likelihood: 'MEDIUM',
    potentialLoss: extraCost,
    potentialLossPercent: percentOfTrade,
    impact: percentOfTrade > 5 ? 'HIGH' : percentOfTrade > 2 ? 'MEDIUM' : 'LOW'
  };
}

/**
 * Calculate simulation risk score
 */
function calculateSimulationRisk(
  scenarios: ScenarioResult[],
  maxLossPercent: number
): number {
  let risk = 0;
  
  // Base risk from maximum loss percentage
  risk += Math.min(50, maxLossPercent * 2);
  
  // Add risk for critical scenarios
  const critical = scenarios.filter(s => s.impact === 'CRITICAL');
  risk += critical.length * 15;
  
  // Add risk for high-likelihood bad scenarios
  const highLikelihoodBad = scenarios.filter(
    s => s.likelihood === 'HIGH' && (s.impact === 'HIGH' || s.impact === 'CRITICAL')
  );
  risk += highLikelihoodBad.length * 10;
  
  return Math.min(100, risk);
}

/**
 * Build detailed simulation reasoning
 */
function buildSimulationReasoning(
  scenarios: ScenarioResult[],
  maxLoss: number,
  maxLossPercent: number,
  criticalCount: number
): string {
  const parts: string[] = [];
  
  // Maximum loss summary
  parts.push(`Maximum potential loss: $${maxLoss.toFixed(2)} (${maxLossPercent.toFixed(1)}%)`);
  
  // Critical scenarios
  if (criticalCount > 0) {
    const critical = scenarios.filter(s => s.impact === 'CRITICAL');
    parts.push(
      `CRITICAL SCENARIOS: ${critical.map(s => `${s.name} (${s.potentialLossPercent.toFixed(1)}%)`).join(', ')}`
    );
  }
  
  // High likelihood risks
  const highLikelihood = scenarios.filter(s => s.likelihood === 'HIGH');
  if (highLikelihood.length > 0) {
    const totalHighLikelihoodLoss = highLikelihood.reduce((sum, s) => sum + s.potentialLoss, 0);
    parts.push(
      `Expected loss in likely scenarios: $${totalHighLikelihoodLoss.toFixed(2)} (${((totalHighLikelihoodLoss / 1000) * 100).toFixed(1)}%)`
    );
  }
  
  // Most dangerous scenario
  const mostDangerous = scenarios.reduce((max, s) => 
    s.potentialLoss > max.potentialLoss ? s : max
  );
  parts.push(
    `Worst case: ${mostDangerous.name} - ${mostDangerous.description}`
  );
  
  // Recommendation
  if (criticalCount > 0) {
    parts.push('RECOMMENDATION: REJECT - multiple critical downside scenarios');
  } else if (maxLossPercent > 15) {
    parts.push('RECOMMENDATION: INVESTIGATE - significant downside risk');
  } else {
    parts.push('Risk is manageable within acceptable parameters');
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
