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
 * Query Uniswap V3 Subgraph for pool data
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
    sqrtPrice: pool.sqrtPrice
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
    sqrtPrice: pool.sqrtPrice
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
