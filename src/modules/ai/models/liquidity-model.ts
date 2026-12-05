/**
 * Liquidity Agent Specialized Model
 * 
 * Slippage and liquidity depth prediction
 * No GPT-4 - mathematical liquidity modeling
 */

export interface LiquidityScore {
  liquidityRating: 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR' | 'CRITICAL';
  slippageRisk: number; // 0-100 (higher = more slippage)
  recommendedMaxTrade: number; // USD
  metrics: LiquidityMetrics;
  warnings: string[];
  confidence: number; // 0-100
}

export interface LiquidityMetrics {
  tvl: number; // Total Value Locked (USD)
  volume24h: number; // 24h trading volume (USD)
  volumeToTvlRatio: number; // Higher = more active
  estimatedSlippage1k: number; // % slippage for $1k trade
  estimatedSlippage10k: number; // % slippage for $10k trade
  estimatedSlippage100k: number; // % slippage for $100k trade
  priceImpactScore: number; // 0-100
}

export interface PoolData {
  tvl: number;
  volume24h: number;
  token0Price?: number;
  token1Price?: number;
  liquidity?: string;
  tvl7daysAgo?: number; // SMART: Track liquidity trend
  volumeHistory?: number[]; // SMART: Historical volumes
}

/**
 * Specialized Liquidity Model - AMM Math Engine
 * Heuristic TVL sensitivity baseline; not a Uniswap V3 quote
 */
export class LiquidityModel {
  // Liquidity thresholds (configured heuristic values)
  private readonly thresholds = {
    excellent: 10_000_000, // $10M+
    good: 1_000_000,       // $1M+
    fair: 100_000,         // $100k+
    poor: 10_000,          // $10k+
    critical: 0            // < $10k
  };

  // Slippage risk weights
  private readonly slippageWeights = {
    lowTvl: 50,          // Low liquidity = high slippage
    lowVolume: 20,       // Low volume = poor price discovery
    highVolatility: 15,  // High vol = unstable pools
    poorRatio: 15        // Bad vol/tvl ratio
  };

  /**
   * Analyze pool liquidity and predict slippage
   */
  predict(pool: PoolData): LiquidityScore {
    const warnings: string[] = [];

    // Calculate core metrics
    const volumeToTvlRatio = pool.tvl > 0 ? pool.volume24h / pool.tvl : 0;

    // Estimate slippage for different trade sizes
    // Using simplified constant product formula: slippage ≈ tradeSize / (2 * TVL)
    const slippage1k = this.estimateSlippage(1_000, pool.tvl);
    const slippage10k = this.estimateSlippage(10_000, pool.tvl);
    const slippage100k = this.estimateSlippage(100_000, pool.tvl);

    // Calculate price impact score
    const priceImpactScore = this.calculatePriceImpactScore(pool);

    const metrics: LiquidityMetrics = {
      tvl: pool.tvl,
      volume24h: pool.volume24h,
      volumeToTvlRatio,
      estimatedSlippage1k: slippage1k,
      estimatedSlippage10k: slippage10k,
      estimatedSlippage100k: slippage100k,
      priceImpactScore
    };

    // Calculate overall slippage risk
    let slippageRisk = 0;

    // 1. TVL-based risk
    if (pool.tvl < this.thresholds.poor) {
      slippageRisk += this.slippageWeights.lowTvl;
      warnings.push(`Very low liquidity ($${(pool.tvl / 1000).toFixed(1)}k)`);
    } else if (pool.tvl < this.thresholds.fair) {
      slippageRisk += this.slippageWeights.lowTvl * 0.6;
      warnings.push(`Low liquidity ($${(pool.tvl / 1000).toFixed(1)}k)`);
    } else if (pool.tvl < this.thresholds.good) {
      slippageRisk += this.slippageWeights.lowTvl * 0.3;
    }

    // 2. Volume-based risk
    if (pool.volume24h < pool.tvl * 0.1) {
      slippageRisk += this.slippageWeights.lowVolume;
      warnings.push('Low trading volume (< 10% of TVL)');
    } else if (pool.volume24h < pool.tvl * 0.3) {
      slippageRisk += this.slippageWeights.lowVolume * 0.5;
    }

    // 3. Volume/TVL ratio risk
    if (volumeToTvlRatio < 0.05) {
      slippageRisk += this.slippageWeights.poorRatio;
      warnings.push('Poor volume/TVL ratio (inactive pool)');
    } else if (volumeToTvlRatio > 5) {
      slippageRisk += this.slippageWeights.highVolatility;
      warnings.push('Extremely high volume/TVL ratio (high volatility)');
    }

    // SMART: Check liquidity trend (rug pull detection)
    const liquidityTrend = this.checkLiquidityTrend(pool);
    if (liquidityTrend.isDraining) {
      slippageRisk += 30;
      warnings.push(`WARNING: Liquidity draining ${liquidityTrend.changePercent.toFixed(1)}% in 7 days - possible rug pull!`);
    }

    // SMART: Check volume health
    const volumeHealth = this.checkVolumeHealth(pool);
    if (!volumeHealth.isHealthy) {
      slippageRisk += 15;
      warnings.push(`Volume ${volumeHealth.trend} - interest fading`);
    }

    // Cap risk at 100
    slippageRisk = Math.min(100, slippageRisk);

    // Determine liquidity rating
    const liquidityRating = this.determineLiquidityRating(pool.tvl);

    // Calculate recommended max trade size (0.5% slippage threshold)
    const recommendedMaxTrade = this.calculateMaxTradeSize(pool.tvl);

    // Add specific warnings
    if (slippage1k > 1) {
      warnings.push(`High slippage for small trades (${slippage1k.toFixed(2)}% for $1k)`);
    }
    if (slippage10k > 3) {
      warnings.push(`Very high slippage for $10k trades (${slippage10k.toFixed(2)}%)`);
    }

    // Calculate confidence based on data quality
    const confidence = this.calculateConfidence(pool);

    return {
      liquidityRating,
      slippageRisk: Math.round(slippageRisk),
      recommendedMaxTrade,
      metrics,
      warnings,
      confidence: Math.round(confidence)
    };
  }

  /**
   * Estimate slippage using constant product formula
   * slippage ≈ tradeSize / (2 * TVL) for x*y=k pools
   */
  private estimateSlippage(tradeSize: number, tvl: number): number {
    if (tvl === 0) return 100; // Max slippage

    // Simplified Uniswap formula: Δp/p ≈ Δx/(2x)
    // where Δx is trade size and x is TVL
    const slippage = (tradeSize / (2 * tvl)) * 100;

    // Add non-linear impact for large trades
    const impactMultiplier = 1 + (tradeSize / tvl) ** 2;

    return Math.min(100, slippage * impactMultiplier);
  }

  /**
   * Calculate price impact score (0-100, higher = worse)
   */
  private calculatePriceImpactScore(pool: PoolData): number {
    const slippage10k = this.estimateSlippage(10_000, pool.tvl);
    
    // Normalize to 0-100 scale
    // 0% slippage = 0 score (excellent)
    // 10% slippage = 100 score (terrible)
    return Math.min(100, slippage10k * 10);
  }

  /**
   * Determine liquidity rating category
   */
  private determineLiquidityRating(tvl: number): LiquidityScore['liquidityRating'] {
    if (tvl >= this.thresholds.excellent) return 'EXCELLENT';
    if (tvl >= this.thresholds.good) return 'GOOD';
    if (tvl >= this.thresholds.fair) return 'FAIR';
    if (tvl >= this.thresholds.poor) return 'POOR';
    return 'CRITICAL';
  }

  /**
   * Calculate recommended maximum trade size (0.5% slippage threshold)
   */
  private calculateMaxTradeSize(tvl: number): number {
    // Solve for tradeSize where slippage = 0.5%
    // 0.5 = tradeSize / (2 * TVL) * 100
    // tradeSize = (0.5 * 2 * TVL) / 100
    const maxTrade = (0.5 * 2 * tvl) / 100;

    // Cap at reasonable limits
    return Math.min(1_000_000, Math.max(100, maxTrade));
  }

  /**
   * Calculate confidence based on data availability
   */
  private calculateConfidence(pool: PoolData): number {
    let confidence = 50;

    if (pool.tvl > 0) confidence += 25;
    if (pool.volume24h > 0) confidence += 25;

    return confidence;
  }

  /**
   * Predict slippage for specific trade size
   */
  predictSlippageForTrade(tradeSize: number, pool: PoolData): {
    slippage: number;
    priceImpact: number;
    recommendation: 'EXECUTE' | 'SPLIT' | 'WAIT';
  } {
    const slippage = this.estimateSlippage(tradeSize, pool.tvl);
    const priceImpact = (tradeSize / pool.tvl) * 100;

    let recommendation: 'EXECUTE' | 'SPLIT' | 'WAIT';

    if (slippage < 0.5) {
      recommendation = 'EXECUTE';
    } else if (slippage < 2) {
      recommendation = 'SPLIT'; // Split into smaller trades
    } else {
      recommendation = 'WAIT'; // Too much slippage
    }

    return {
      slippage: Math.round(slippage * 100) / 100,
      priceImpact: Math.round(priceImpact * 100) / 100,
      recommendation
    };
  }

  /**
   * SMART: Detect liquidity draining (rug pull warning)
   */
  private checkLiquidityTrend(pool: PoolData): { isDraining: boolean; changePercent: number } {
    if (!pool.tvl7daysAgo || pool.tvl7daysAgo === 0) {
      return { isDraining: false, changePercent: 0 };
    }
    const changePercent = ((pool.tvl - pool.tvl7daysAgo) / pool.tvl7daysAgo) * 100;
    const isDraining = changePercent < -20; // 20% drop in 7 days = warning
    return { isDraining, changePercent };
  }

  /**
   * SMART: Check if volume is declining (interest fading)
   */
  private checkVolumeHealth(pool: PoolData): { isHealthy: boolean; trend: string } {
    if (!pool.volumeHistory || pool.volumeHistory.length < 7) {
      return { isHealthy: true, trend: 'UNKNOWN' };
    }
    const recentAvg = pool.volumeHistory.slice(-3).reduce((a, b) => a + b, 0) / 3;
    const olderAvg = pool.volumeHistory.slice(0, 3).reduce((a, b) => a + b, 0) / 3;
    const change = ((recentAvg - olderAvg) / olderAvg) * 100;
    
    if (change < -30) return { isHealthy: false, trend: 'DECLINING' };
    if (change > 30) return { isHealthy: true, trend: 'GROWING' };
    return { isHealthy: true, trend: 'STABLE' };
  }
}

