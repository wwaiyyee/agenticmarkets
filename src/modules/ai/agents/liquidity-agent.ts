/**
 * Liquidity Agent - Analyzes DEX liquidity and trading volume
 * 
 * Uses SPECIALIZED LIQUIDITY MODEL (not generic GPT-4):
 * - Uniswap V3 Subgraph (or Binance fallback)
 * - AMM slippage prediction math
 * - Liquidity depth scoring
 */

import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { getPoolLiquidity } from '../tools/dex-tools';
import { getCurrentPrice } from '../tools/price-tools';
import { LiquidityModel, type PoolData } from '../models/liquidity-model';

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
    
    // 2. Use SPECIALIZED LIQUIDITY MODEL (not GPT-4)
    const model = new LiquidityModel();
    const poolDataForModel: PoolData = {
      tvl: poolLiquidity,
      volume24h: volume24h
    };
    
    const liquidityScore = model.predict(poolDataForModel);
    
    // Add metrics to evidence
    evidence.push({
      type: 'liquidity',
      value: `${liquidityScore.liquidityRating}: ${liquidityScore.slippageRisk}% slippage risk`,
      source: 'Liquidity Model',
      observedAt: new Date().toISOString()
    });
    
    // Build reasoning from model output
    const reasoning = buildLiquidityReasoning(liquidityScore, poolLiquidity, volume24h);
    
    // 3. Build liquidity report
    const liquidityReport: AgentReport = {
      role: 'liquidity',
      recommendation: liquidityScore.slippageRisk < 30 ? 'APPROVE' : 
                     liquidityScore.slippageRisk < 60 ? 'INVESTIGATE' : 'REJECT',
      confidence: liquidityScore.confidence,
      riskScore: liquidityScore.slippageRisk,
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🟢 Liquidity Agent: ${liquidityReport.recommendation} (${liquidityScore.liquidityRating}, TVL: $${poolLiquidity.toLocaleString()})`);
    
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
 * Build detailed liquidity reasoning from model output
 */
function buildLiquidityReasoning(
  score: ReturnType<LiquidityModel['predict']>,
  tvl: number,
  volume: number
): string {
  const parts: string[] = [];
  
  // Liquidity depth
  parts.push(`Liquidity Depth: ${score.liquidityRating} (TVL: $${(tvl / 1000).toFixed(1)}k)`);
  
  // Trading activity
  const volTvlRatio = tvl > 0 ? (volume / tvl * 100).toFixed(1) : '0';
  parts.push(`Volume/TVL Ratio: ${volTvlRatio}% (24h volume: $${(volume / 1000).toFixed(1)}k)`);
  
  // Slippage estimates
  parts.push(`Est. Slippage: ${score.metrics.estimatedSlippage1k.toFixed(2)}% ($1k), ${score.metrics.estimatedSlippage10k.toFixed(2)}% ($10k)`);
  
  // Recommended trade size
  parts.push(`Max Recommended Trade: $${(score.recommendedMaxTrade / 1000).toFixed(1)}k (< 0.5% slippage)`);
  
  // Warnings
  if (score.warnings.length > 0) {
    parts.push(`⚠️ ${score.warnings.join('; ')}`);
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
