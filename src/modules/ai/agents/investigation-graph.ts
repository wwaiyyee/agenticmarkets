/**
 * LangGraph Investigation Workflow
 * 
 * Orchestrates the 3 core agents sequentially:
 * START → Market → Security → Liquidity → Decision → END
 * 
 * Note: LangGraph.js parallel execution is complex, so we run sequentially for now
 */

import type { InvestigationState } from './types';
import { marketAgentNode } from './market-agent';
import { securityAgentNode } from './security-agent';
import { liquidityAgentNode } from './liquidity-agent';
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

    // 4. Final decision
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
