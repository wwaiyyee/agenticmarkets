/**
 * Liquidity Agent - Analyzes DEX liquidity and trading volume
 * 
 * Uses:
 * - Uniswap V3 Subgraph (or Binance fallback)
 * - GPT-4 for liquidity risk assessment
 */

import { ChatOpenAI } from '@langchain/openai';
import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { getPoolLiquidity } from '../tools/dex-tools';
import { getCurrentPrice } from '../tools/price-tools';

/**
 * Liquidity agent node - analyzes pool liquidity and volume
 */
export async function liquidityAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🟢 Liquidity Agent: Starting analysis...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  
  try {
    // 1. Get pool liquidity data
    const poolData = await getPoolLiquidity(state.tokenAddress);
    
    let poolLiquidity = 0;
    let volume24h = 0;
    
    if (poolData.success && poolData.pools && poolData.pools.length > 0) {
      // Use largest pool
      const mainPool = poolData.pools[0];
      poolLiquidity = mainPool.liquidityUSD;
      volume24h = mainPool.volumeUSD;
      
      evidence.push({
        type: 'liquidity',
        value: poolLiquidity,
        source: 'Uniswap V3 Subgraph',
        observedAt: new Date().toISOString()
      });
      
      evidence.push({
        type: 'liquidity',
        value: volume24h,
        source: 'Uniswap V3 24h Volume',
        observedAt: new Date().toISOString()
      });
    } else {
      // Fallback: Estimate from price data
      console.warn('⚠️  Liquidity Agent: Using Binance data as fallback');
      const price = state.currentPrice || await getCurrentPrice(state.tokenSymbol);
      
      if (price) {
        // Conservative estimate: assume moderate liquidity
        poolLiquidity = price * 10000; // Rough estimate
        volume24h = price * 5000; // Rough estimate
        
        evidence.push({
          type: 'liquidity',
          value: 'Estimated from price data',
          source: 'Binance fallback',
          observedAt: new Date().toISOString()
        });
      }
    }
    
    // 2. Use GPT-4 to assess liquidity risk
    const llm = new ChatOpenAI({
      modelName: 'gpt-4',
      temperature: 0.3,
      openAIApiKey: process.env.OPENAI_API_KEY
    });
    
    const prompt = `You are a DeFi liquidity analyst. Analyze the liquidity for ${state.tokenSymbol}:

Pool Liquidity (TVL): $${poolLiquidity.toLocaleString()}
24h Trading Volume: $${volume24h.toLocaleString()}
Volume/TVL Ratio: ${poolLiquidity > 0 ? (volume24h / poolLiquidity * 100).toFixed(2) : 'N/A'}%

Provide a concise liquidity assessment (2-3 sentences):
1. Liquidity depth (Deep / Moderate / Shallow / Very Low)
2. Trading activity level
3. Slippage risk (Low / Medium / High)

Be direct and conservative. Consider that:
- TVL < $100k = Very Low liquidity (high slippage risk)
- TVL $100k-$1M = Low liquidity (moderate slippage)
- TVL $1M-$10M = Moderate liquidity
- TVL > $10M = Deep liquidity`;

    const response = await llm.invoke(prompt);
    const reasoning = typeof response.content === 'string' 
      ? response.content 
      : JSON.stringify(response.content);
    
    // 3. Calculate liquidity risk score
    const riskScore = calculateLiquidityRisk(poolLiquidity, volume24h);
    
    // 4. Build liquidity report
    const liquidityReport: AgentReport = {
      role: 'liquidity',
      recommendation: riskScore < 40 ? 'APPROVE' : riskScore < 70 ? 'INVESTIGATE' : 'REJECT',
      confidence: poolData.success ? 85 : 60, // Lower confidence for fallback
      riskScore,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🟢 Liquidity Agent: ${liquidityReport.recommendation} (TVL: $${poolLiquidity.toLocaleString()})`);
    
    return {
      poolLiquidity,
      volume24h,
      liquidityReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Liquidity Agent error:', errorMsg);
    errors.push(`Liquidity Agent: ${errorMsg}`);
    
    return {
      errors,
      liquidityReport: createErrorReport('liquidity', errorMsg)
    };
  }
}

/**
 * Calculate liquidity risk score (0-100, higher = riskier)
 */
function calculateLiquidityRisk(tvl: number, volume24h: number): number {
  let risk = 50; // Start neutral
  
  // TVL-based risk
  if (tvl < 100_000) {
    risk += 40; // Very low liquidity
  } else if (tvl < 1_000_000) {
    risk += 25; // Low liquidity
  } else if (tvl < 10_000_000) {
    risk += 10; // Moderate liquidity
  } else {
    risk -= 20; // Deep liquidity (reduce risk)
  }
  
  // Volume/TVL ratio
  const volumeRatio = tvl > 0 ? (volume24h / tvl) : 0;
  if (volumeRatio < 0.05) {
    risk += 15; // Very low trading activity
  } else if (volumeRatio > 1) {
    risk += 10; // Unusually high volume (possible manipulation)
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
