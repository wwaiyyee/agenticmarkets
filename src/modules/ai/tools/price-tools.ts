import axios from 'axios';

export interface PriceData {
  price: number;
  volume?: number;
  timestamp: number;
  source: string;
}

export interface PriceHistoryData {
  prices: number[];
  timestamps: number[];
  source: string;
}

// Token symbol mapping (expand as needed)
const TOKEN_SYMBOLS: Record<string, string> = {
  'ethereum': 'ETH',
  'weth': 'WETH',
  'usdc': 'USDC',
  'usdt': 'USDT',
  'dai': 'DAI'
};

function normalizeSymbol(token: string): string {
  const lower = token.toLowerCase();
  return TOKEN_SYMBOLS[lower] || token.toUpperCase();
}

/**
 * Source 1: Uniswap V3 Subgraph (Primary - most relevant for DeFi)
 */
async function getUniswapPrice(tokenA: string, tokenB: string): Promise<PriceData> {
  // For simplicity, we'll query pools and get token prices
  // In production, you'd want exact pool addresses
  const symbolA = normalizeSymbol(tokenA);
  const symbolB = normalizeSymbol(tokenB);
  
  const query = `{
    pools(
      first: 1
      orderBy: volumeUSD
      orderDirection: desc
      where: {
        token0_: { symbol: "${symbolA}" }
        token1_: { symbol: "${symbolB}" }
      }
    ) {
      id
      token0Price
      token1Price
      volumeUSD
      liquidity
    }
  }`;
  
  const response = await axios.post(
    'https://api.thegraph.com/subgraphs/name/uniswap/uniswap-v3',
    { query },
    { timeout: 10000 }
  );
  
  if (!response.data?.data?.pools?.length) {
    throw new Error(`No Uniswap pool found for ${symbolA}/${symbolB}`);
  }
  
  const pool = response.data.data.pools[0];
  
  return {
    price: parseFloat(pool.token0Price),
    volume: parseFloat(pool.volumeUSD),
    timestamp: Date.now(),
    source: 'uniswap_v3'
  };
}

/**
 * Source 2: Binance Public API (Free, no key needed)
 */
async function getBinancePrice(tokenSymbol: string): Promise<PriceData> {
  const symbol = normalizeSymbol(tokenSymbol);
  
  // Binance requires pair format like ETHUSDT
  const pair = `${symbol}USDT`;
  
  const response = await axios.get(
    `https://api.binance.com/api/v3/ticker/24hr?symbol=${pair}`,
    { timeout: 10000 }
  );
  
  return {
    price: parseFloat(response.data.lastPrice),
    volume: parseFloat(response.data.volume) * parseFloat(response.data.lastPrice),
    timestamp: Date.now(),
    source: 'binance'
  };
}

/**
 * Source 3: CryptoCompare (Free 50k calls/month)
 */
async function getCryptoComparePrice(tokenSymbol: string): Promise<PriceData> {
  const symbol = normalizeSymbol(tokenSymbol);
  
  const response = await axios.get(
    `https://min-api.cryptocompare.com/data/pricemultifull?fsyms=${symbol}&tsyms=USD`,
    { timeout: 10000 }
  );
  
  if (!response.data?.RAW?.[symbol]?.USD) {
    throw new Error(`CryptoCompare: No data for ${symbol}`);
  }
  
  const data = response.data.RAW[symbol].USD;
  
  return {
    price: data.PRICE,
    volume: data.VOLUME24HOURTO,
    timestamp: Date.now(),
    source: 'cryptocompare'
  };
}

/**
 * Source 4: Coinbase Public API (Free)
 */
async function getCoinbasePrice(tokenSymbol: string): Promise<PriceData> {
  const symbol = normalizeSymbol(tokenSymbol);
  const pair = `${symbol}-USD`;
  
  const response = await axios.get(
    `https://api.coinbase.com/v2/prices/${pair}/spot`,
    { timeout: 10000 }
  );
  
  return {
    price: parseFloat(response.data.data.amount),
    timestamp: Date.now(),
    source: 'coinbase'
  };
}

/**
 * Main price fetcher with automatic fallback
 */
export async function fetchPrice(tokenSymbol: string, quoteToken: string = 'USD'): Promise<PriceData> {
  const errors: string[] = [];
  
  // Try Uniswap first if it's a token pair query
  if (quoteToken.toUpperCase() !== 'USD') {
    try {
      return await getUniswapPrice(tokenSymbol, quoteToken);
    } catch (err) {
      errors.push(`Uniswap: ${err instanceof Error ? err.message : 'unknown error'}`);
    }
  }
  
  // Try Binance
  try {
    return await getBinancePrice(tokenSymbol);
  } catch (err) {
    errors.push(`Binance: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
  
  // Try CryptoCompare
  try {
    return await getCryptoComparePrice(tokenSymbol);
  } catch (err) {
    errors.push(`CryptoCompare: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
  
  // Try Coinbase
  try {
    return await getCoinbasePrice(tokenSymbol);
  } catch (err) {
    errors.push(`Coinbase: ${err instanceof Error ? err.message : 'unknown error'}`);
  }
  
  // All sources failed
  throw new Error(`All price sources failed: ${errors.join('; ')}`);
}

/**
 * Fetch historical prices for technical analysis
 * Uses Binance klines (candlestick data)
 */
export async function fetchPriceHistory(
  tokenSymbol: string,
  days: number = 7
): Promise<PriceHistoryData> {
  const symbol = normalizeSymbol(tokenSymbol);
  const pair = `${symbol}USDT`;
  
  // Use 1-hour intervals
  const interval = '1h';
  const limit = days * 24;
  
  try {
    const response = await axios.get(
      `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=${interval}&limit=${limit}`,
      { timeout: 15000 }
    );
    
    // Binance klines format: [timestamp, open, high, low, close, volume, ...]
    const prices = response.data.map((candle: number[]) => parseFloat(candle[4].toString())); // closing price
    const timestamps = response.data.map((candle: number[]) => candle[0] as number); // timestamp
    
    return {
      prices,
      timestamps,
      source: 'binance_klines'
    };
  } catch (err) {
    // Fallback: try CryptoCompare histohour
    try {
      const response = await axios.get(
        `https://min-api.cryptocompare.com/data/v2/histohour?fsym=${symbol}&tsym=USD&limit=${limit}`,
        { timeout: 15000 }
      );
      
      const data = response.data.Data.Data;
      const prices = data.map((d: { close: number }) => d.close);
      const timestamps = data.map((d: { time: number }) => d.time * 1000);
      
      return {
        prices,
        timestamps,
        source: 'cryptocompare_history'
      };
    } catch {
      throw new Error(`Failed to fetch price history: ${err instanceof Error ? err.message : 'unknown'}`);
    }
  }
}

/**
 * Calculate current volatility (standard deviation of returns)
 */
export function calculateVolatility(prices: number[]): number {
  if (prices.length < 2) return 0;
  
  // Calculate returns
  const returns: number[] = [];
  for (let i = 1; i < prices.length; i++) {
    returns.push((prices[i] - prices[i - 1]) / prices[i - 1]);
  }
  
  // Calculate mean
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  
  // Calculate variance
  const variance = returns.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / returns.length;
  
  // Return standard deviation (annualized for 1h data: sqrt(24*365))
  return Math.sqrt(variance) * Math.sqrt(24 * 365);
}

// Convenience wrappers for agents
export async function getCurrentPrice(tokenSymbol: string): Promise<number | null> {
  const result = await fetchPrice(tokenSymbol);
  return result.price;
}

export async function getHistoricalPrices(
  tokenSymbol: string, 
  hours: number
): Promise<Array<{ timestamp: number; price: number }>> {
  const result = await fetchPriceHistory(tokenSymbol, hours);
  return result.prices.map((price, i) => ({
    timestamp: result.timestamps[i],
    price
  }));
}
