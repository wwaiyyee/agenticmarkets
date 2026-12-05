/**
 * LangGraph Investigation Workflow
 * 
 * Orchestrates all 6 agents sequentially:
 * START → Market → Security → Liquidity → Red-team → Simulation → Decision → END
 * 
 * Flow:
 * 1. Market Agent: Technical analysis and price prediction
 * 2. Security Agent: Contract verification and risk assessment
 * 3. Liquidity Agent: Pool depth and slippage analysis
 * 4. Red-team Agent: Cross-validation and contradiction detection
 * 5. Simulation Agent: Downside scenarios and max loss calculation
 * 6. Decision Agent: Final recommendation synthesis
 */

import type { InvestigationState } from './types';
import { marketAgentNode } from './market-agent';
import { securityAgentNode } from './security-agent';
import { liquidityAgentNode } from './liquidity-agent';
import { redteamAgentNode } from './redteam-agent';
import { simulationAgentNode } from './simulation-agent';
import { decisionAgentNode } from './decision-agent';

/**
 * Run investigation for a given token (sequential execution)
 */
export async function runInvestigation(
  tokenSymbol: string,
  tokenAddress: string,
  chainId: number = 1
): Promise<InvestigationState> {
  console.log('═══════════════════════════════════════');
  console.log(`🔍 Starting Investigation: ${tokenSymbol}`);
  console.log(`📍 Address: ${tokenAddress}`);
  console.log(`⛓️  Chain: ${chainId}`);
  console.log('═══════════════════════════════════════\n');

  let state: InvestigationState = {
    tokenSymbol,
    tokenAddress,
    chainId,
    errors: []
  };

  // Run agents sequentially
  try {
    // 1. Market analysis
    const marketResult = await marketAgentNode(state);
    state = { ...state, ...marketResult };

    // 2. Security analysis
    const securityResult = await securityAgentNode(state);
    state = { ...state, ...securityResult };

    // 3. Liquidity analysis
    const liquidityResult = await liquidityAgentNode(state);
    state = { ...state, ...liquidityResult };

    // 4. Red-team validation
    const redteamResult = await redteamAgentNode(state);
    state = { ...state, ...redteamResult };

    // 5. Simulation analysis
    const simulationResult = await simulationAgentNode(state);
    state = { ...state, ...simulationResult };

    // 6. Final decision
    const decisionResult = await decisionAgentNode(state);
    state = { ...state, ...decisionResult };

  } catch (error) {
    console.error('❌ Investigation failed:', error);
    state.errors.push(error instanceof Error ? error.message : String(error));
  }

  console.log('\n═══════════════════════════════════════');
  console.log('📊 Investigation Complete');
  console.log('═══════════════════════════════════════');

  return state;
}
