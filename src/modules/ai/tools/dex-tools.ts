import axios from 'axios';

export interface PoolData {
  poolId: string;
  token0: string;
  token1: string;
  liquidity: string;
  liquidityUSD: number;
  volumeUSD: number;
  token0Price: number;
  token1Price: number;
  feeTier: number;
  sqrtPrice: string;
  dex: 'saucerswap' | 'uniswap';
  network: 'hedera' | 'ethereum';
}

export interface CrossDEXComparison {
  hedera?: PoolData;
  ethereum?: PoolData;
  recommendation: {
    preferredDex: 'hedera' | 'ethereum' | 'both' | 'neither';
    reason: string;
    liquidityAdvantage?: string;
    riskComparison?: string;
  };
}

export interface LiquidityAnalysis {
  priceImpact: number; // Percentage
  liquidityDepth: number; // USD
  dailyVolume: number; // USD
  volumeToLiquidityRatio: number;
  isLiquiditySufficient: boolean;
  risks: string[];
}

/**
 * Query SaucerSwap API for pool data (Hedera native)
 */
export async function getSaucerSwapPool(
  tokenSymbol: string
): Promise<PoolData | null> {
  try {
    // Get all SaucerSwap pools
    const response = await axios.get(
      'https://api.saucerswap.finance/pools',
      { timeout: 15000 }
    );
    
    // Find pool with the token
    const pool = response.data.find((p: { tokenA: { symbol: string }, tokenB: { symbol: string } }) => 
      p.tokenA.symbol.toUpperCase() === tokenSymbol.toUpperCase() ||
      p.tokenB.symbol.toUpperCase() === tokenSymbol.toUpperCase()
    );
    
    if (!pool) {
      return null;
    }
    
    return {
      poolId: pool.id || pool.contractId,
      token0: pool.tokenA.symbol,
      token1: pool.tokenB.symbol,
      liquidity: pool.liquidity || '0',
      liquidityUSD: parseFloat(pool.liquidityUsd || '0'),
      volumeUSD: parseFloat(pool.volumeUsd24h || '0'),
      token0Price: parseFloat(pool.tokenA.priceUsd || '0'),
      token1Price: parseFloat(pool.tokenB.priceUsd || '0'),
      feeTier: parseInt(pool.fee || '3000'),
      sqrtPrice: '0', // SaucerSwap doesn't expose sqrtPrice in same format
      dex: 'saucerswap',
      network: 'hedera'
    };
  } catch (err) {
    throw new Error(`SaucerSwap: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
}

/**
 * Query Uniswap V3 Subgraph for pool data (Ethereum comparison)
 */
export async function getUniswapPool(
  token0Address: string,
  token1Address: string
): Promise<PoolData> {
  const query = `{
    pools(
      first: 1
      orderBy: volumeUSD
      orderDirection: desc
      where: {
        token0: "${token0Address.toLowerCase()}"
        token1: "${token1Address.toLowerCase()}"
      }
    ) {
      id
      token0 {
        symbol
      }
      token1 {
        symbol
      }
      liquidity
      volumeUSD
      token0Price
      token1Price
      feeTier
      sqrtPrice
      totalValueLockedUSD
    }
  }`;
  
  const response = await axios.post(
    'https://api.thegraph.com/subgraphs/name/uniswap/uniswap-v3',
    { query },
    { timeout: 15000 }
  );
  
  if (!response.data?.data?.pools?.length) {
    throw new Error(`No Uniswap pool found for ${token0Address}/${token1Address}`);
  }
  
  const pool = response.data.data.pools[0];
  
  return {
    poolId: pool.id,
    token0: pool.token0.symbol,
    token1: pool.token1.symbol,
    liquidity: pool.liquidity,
    liquidityUSD: parseFloat(pool.totalValueLockedUSD || '0'),
    volumeUSD: parseFloat(pool.volumeUSD || '0'),
    token0Price: parseFloat(pool.token0Price || '0'),
    token1Price: parseFloat(pool.token1Price || '0'),
    feeTier: parseInt(pool.feeTier || '3000'),
    sqrtPrice: pool.sqrtPrice,
    dex: 'uniswap',
    network: 'ethereum'
  };
}

/**
 * Alternative: Search pools by token symbols
 */
export async function findPoolBySymbols(
  symbol0: string,
  symbol1: string
): Promise<PoolData> {
  const query = `{
    pools(
      first: 1
      orderBy: volumeUSD
      orderDirection: desc
      where: {
        token0_: { symbol: "${symbol0.toUpperCase()}" }
        token1_: { symbol: "${symbol1.toUpperCase()}" }
      }
    ) {
      id
      token0 {
        id
        symbol
      }
      token1 {
        id
        symbol
      }
      liquidity
      volumeUSD
      token0Price
      token1Price
      feeTier
      sqrtPrice
      totalValueLockedUSD
    }
  }`;
  
  const response = await axios.post(
    'https://api.thegraph.com/subgraphs/name/uniswap/uniswap-v3',
    { query },
    { timeout: 15000 }
  );
  
  if (!response.data?.data?.pools?.length) {
    throw new Error(`No Uniswap pool found for ${symbol0}/${symbol1}`);
  }
  
  const pool = response.data.data.pools[0];
  
  return {
    poolId: pool.id,
    token0: pool.token0.symbol,
    token1: pool.token1.symbol,
    liquidity: pool.liquidity,
    liquidityUSD: parseFloat(pool.totalValueLockedUSD || '0'),
    volumeUSD: parseFloat(pool.volumeUSD || '0'),
    token0Price: parseFloat(pool.token0Price || '0'),
    token1Price: parseFloat(pool.token1Price || '0'),
    feeTier: parseInt(pool.feeTier || '3000'),
    sqrtPrice: pool.sqrtPrice,
    dex: 'uniswap',
    network: 'ethereum'
  };
}

/**
 * Calculate price impact for a given trade size
 * Uses constant product formula approximation
 */
export function calculatePriceImpact(
  tradeAmountUSD: number,
  poolLiquidityUSD: number
): number {
  if (poolLiquidityUSD === 0) return 100;
  
  // Simplified constant product formula: x * y = k
  // Price impact ≈ tradeAmount / (2 * liquidity)
  // This is an approximation; real Uniswap V3 uses concentrated liquidity
  const impact = (tradeAmountUSD / poolLiquidityUSD) * 100;
  
  return Math.min(impact, 100);
}

/**
 * Analyze liquidity conditions for a trade
 */
export function analyzeLiquidity(
  pool: PoolData,
  tradeAmountToken0: number,
  token0PriceUSD: number
): LiquidityAnalysis {
  const risks: string[] = [];
  
  // Calculate trade size in USD
  const tradeAmountUSD = tradeAmountToken0 * token0PriceUSD;
  
  // Calculate price impact
  const priceImpact = calculatePriceImpact(tradeAmountUSD, pool.liquidityUSD);
  
  // Calculate volume to liquidity ratio (higher is better)
  const volumeToLiquidityRatio = pool.liquidityUSD > 0 
    ? pool.volumeUSD / pool.liquidityUSD 
    : 0;
  
  // Risk assessment
  if (pool.liquidityUSD < 10000) {
    risks.push('very_low_liquidity');
  } else if (pool.liquidityUSD < 100000) {
    risks.push('low_liquidity');
  }
  
  if (priceImpact > 5) {
    risks.push('high_price_impact');
  } else if (priceImpact > 2) {
    risks.push('moderate_price_impact');
  }
  
  if (pool.volumeUSD < 1000) {
    risks.push('very_low_volume');
  } else if (pool.volumeUSD < 10000) {
    risks.push('low_volume');
  }
  
  if (volumeToLiquidityRatio < 0.1) {
    risks.push('low_trading_activity');
  }
  
  // Determine if liquidity is sufficient
  const isLiquiditySufficient = 
    pool.liquidityUSD >= 100000 &&
    priceImpact <= 2 &&
    pool.volumeUSD >= 10000;
  
  return {
    priceImpact,
    liquidityDepth: pool.liquidityUSD,
    dailyVolume: pool.volumeUSD,
    volumeToLiquidityRatio,
    isLiquiditySufficient,
    risks
  };
}

/**
 * Get pool stats for multiple pairs (for comparison)
 */
export async function comparePoolLiquidity(
  pairs: Array<{ token0: string; token1: string }>
): Promise<PoolData[]> {
  const pools = await Promise.allSettled(
    pairs.map(pair => findPoolBySymbols(pair.token0, pair.token1))
  );
  
  return pools
    .filter((result): result is PromiseFulfilledResult<PoolData> => result.status === 'fulfilled')
    .map(result => result.value);
}

// Wrapper for agents
export async function getPoolLiquidity(tokenAddress: string) {
  try {
    // For now, use WETH as token1 (most common pair)
    const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
    const pool = await getUniswapPool(tokenAddress, WETH);
    return {
      success: true,
      pools: pool ? [pool] : []
    };
  } catch (error) {
    return {
      success: false,
      pools: [],
      error: error instanceof Error ? error.message : 'Unknown error'
    };
  }
}

/**
 * Compare liquidity across Hedera (SaucerSwap) and Ethereum (Uniswap)
 */
export async function compareCrossChainLiquidity(
  tokenSymbol: string
): Promise<CrossDEXComparison> {
  const result: CrossDEXComparison = {
    recommendation: {
      preferredDex: 'neither',
      reason: 'No liquidity data available'
    }
  };
  
  // Try SaucerSwap (Hedera)
  try {
    const hederaPool = await getSaucerSwapPool(tokenSymbol);
    if (hederaPool) {
      result.hedera = hederaPool;
    }
  } catch {
    // SaucerSwap unavailable
  }
  
  // Try Uniswap (Ethereum)
  try {
    const ethPool = await findPoolBySymbols(tokenSymbol, 'USDC');
    result.ethereum = ethPool;
  } catch {
    // Uniswap unavailable
  }
  
  // Compare and generate recommendation
  if (result.hedera && result.ethereum) {
    const hederaLiq = result.hedera.liquidityUSD;
    const ethLiq = result.ethereum.liquidityUSD;
    const hederaVol = result.hedera.volumeUSD;
    const ethVol = result.ethereum.volumeUSD;
    
    const liquidityDiff = ((hederaLiq - ethLiq) / ethLiq) * 100;
    
    // Decide based on liquidity and volume
    if (hederaLiq > ethLiq * 1.2 && hederaVol > ethVol * 0.8) {
      result.recommendation = {
        preferredDex: 'hedera',
        reason: `Hedera (SaucerSwap) has ${liquidityDiff.toFixed(1)}% more liquidity with competitive volume`,
        liquidityAdvantage: `$${(hederaLiq - ethLiq).toFixed(0)} more liquidity`,
        riskComparison: 'Lower slippage expected on Hedera'
      };
    } else if (ethLiq > hederaLiq * 1.2 && ethVol > hederaVol * 0.8) {
      result.recommendation = {
        preferredDex: 'ethereum',
        reason: `Ethereum (Uniswap) has ${Math.abs(liquidityDiff).toFixed(1)}% more liquidity with competitive volume`,
        liquidityAdvantage: `$${(ethLiq - hederaLiq).toFixed(0)} more liquidity`,
        riskComparison: 'Lower slippage expected on Ethereum'
      };
    } else {
      result.recommendation = {
        preferredDex: 'both',
        reason: 'Both DEXs have comparable liquidity and volume',
        liquidityAdvantage: 'No significant liquidity advantage',
        riskComparison: 'Consider splitting trade across both chains for best execution'
      };
    }
  } else if (result.hedera) {
    result.recommendation = {
      preferredDex: 'hedera',
      reason: 'Only available on Hedera (SaucerSwap)',
      liquidityAdvantage: `$${result.hedera.liquidityUSD.toFixed(0)} TVL`
    };
  } else if (result.ethereum) {
    result.recommendation = {
      preferredDex: 'ethereum',
      reason: 'Only available on Ethereum (Uniswap)',
      liquidityAdvantage: `$${result.ethereum.liquidityUSD.toFixed(0)} TVL`
    };
  }
  
  return result;
}
