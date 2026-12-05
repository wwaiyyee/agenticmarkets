import { RSI, BollingerBands, SMA, EMA } from 'technicalindicators';

export interface TechnicalAnalysis {
  rsi: number;
  macd: {
    MACD: number;
    signal: number;
    histogram: number;
  };
  bollinger: {
    upper: number;
    middle: number;
    lower: number;
  };
  sma20: number;
  ema50: number;
  signal: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  confidence: number; // 0-1
  reasoning: string[];
}

/**
 * Calculate all technical indicators and generate trading signal
 * Deterministic indicator baseline; no AURA backtest or calibration is claimed
 */
export function calculateIndicators(prices: number[]): TechnicalAnalysis {
  if (prices.some(price => !Number.isFinite(price) || price <= 0)) throw new Error("Invalid price history");
  if (prices.length < 50) {
    throw new Error(`Insufficient price data: need 50 points, got ${prices.length}`);
  }
  
  const currentPrice = prices[prices.length - 1];
  const reasoning: string[] = [];
  
  // RSI (Relative Strength Index) - 14 period
  const rsiValues = RSI.calculate({ values: prices, period: 14 });
  const rsi = prices.every(price => price === prices[0]) ? 50 : rsiValues[rsiValues.length - 1]; // Neutral convention for an entirely constant series
  
  // EMA signal is computed explicitly because the installed MACD helper
  // drops a valid zero signal on constant-price series.
  const fast = EMA.calculate({ values: prices, period: 12 });
  const slow = EMA.calculate({ values: prices, period: 26 });
  const macdSeries = slow.map((value, index) => fast[index + 14] - value);
  let macdSignal = macdSeries.slice(0, 9).reduce((sum, value) => sum + value, 0) / 9;
  for (const value of macdSeries.slice(9)) macdSignal = macdSignal + (value - macdSignal) * (2 / 10);
  const macdValue = macdSeries[macdSeries.length - 1];
  const macd = { MACD: macdValue, signal: macdSignal, histogram: macdValue - macdSignal };

  // Bollinger Bands - 20 period, 2 std dev
  const bbValues = BollingerBands.calculate({
    period: 20,
    values: prices,
    stdDev: 2
  });
  const bollinger = bbValues[bbValues.length - 1];
  
  // Simple Moving Average - 20 period
  const sma20Values = SMA.calculate({ period: 20, values: prices });
  const sma20 = sma20Values[sma20Values.length - 1];
  
  // Exponential Moving Average - 50 period
  const ema50Values = EMA.calculate({ period: 50, values: prices });
  const ema50 = ema50Values[ema50Values.length - 1];
  
  if (!bollinger || ![rsi, macd.MACD, macd.signal, macd.histogram, sma20, ema50].every(Number.isFinite)) {
    throw new Error("Indicator calculation unavailable");
  }
  // --- Signal Generation Logic ---
  // Combine multiple indicators for robust signal
  
  let bullishSignals = 0;
  let bearishSignals = 0;
  
  // 1. RSI Analysis
  if (rsi < 30) {
    bullishSignals++;
    reasoning.push('RSI oversold (< 30) suggests potential upward reversal');
  } else if (rsi > 70) {
    bearishSignals++;
    reasoning.push('RSI overbought (> 70) suggests potential downward correction');
  }
  
  // Extreme RSI
  if (rsi < 20) {
    bullishSignals++;
    reasoning.push('Extreme RSI (< 20) indicates strong oversold condition');
  } else if (rsi > 80) {
    bearishSignals++;
    reasoning.push('Extreme RSI (> 80) indicates strong overbought condition');
  }
  
  // 2. MACD Analysis
  if (macd.histogram > 0 && macd.MACD > macd.signal) {
    bullishSignals++;
    reasoning.push('MACD histogram positive with bullish crossover');
  } else if (macd.histogram < 0 && macd.MACD < macd.signal) {
    bearishSignals++;
    reasoning.push('MACD histogram negative with bearish crossover');
  }
  
  // Strong MACD momentum
  if (Math.abs(macd.histogram / currentPrice) > 0.01) {
    if (macd.histogram > 0) {
      bullishSignals++;
      reasoning.push('Strong bullish MACD momentum');
    } else {
      bearishSignals++;
      reasoning.push('Strong bearish MACD momentum');
    }
  }
  
  // 3. Bollinger Bands Analysis
  const bbPosition = bollinger.upper === bollinger.lower ? 0.5 : (currentPrice - bollinger.lower) / (bollinger.upper - bollinger.lower);
  if (bbPosition < 0.2) {
    bullishSignals++;
    reasoning.push('Price near lower Bollinger Band (oversold)');
  } else if (bbPosition > 0.8) {
    bearishSignals++;
    reasoning.push('Price near upper Bollinger Band (overbought)');
  }
  
  // 4. Moving Average Crossover
  if (currentPrice > sma20 && sma20 > ema50) {
    bullishSignals++;
    reasoning.push('Price above SMA20 and SMA20 above EMA50 (bullish trend)');
  } else if (currentPrice < sma20 && sma20 < ema50) {
    bearishSignals++;
    reasoning.push('Price below SMA20 and SMA20 below EMA50 (bearish trend)');
  }
  
  // 5. Price vs Moving Averages
  const priceVsSMA = (currentPrice - sma20) / sma20;
  if (priceVsSMA > 0.05) {
    // Price > 5% above SMA20
    bearishSignals++;
    reasoning.push('Price significantly above SMA20 (potential pullback)');
  } else if (priceVsSMA < -0.05) {
    // Price > 5% below SMA20
    bullishSignals++;
    reasoning.push('Price significantly below SMA20 (potential bounce)');
  }
  
  // --- Determine Final Signal ---
  let signal: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  let confidence = 0.5;
  
  const totalSignals = bullishSignals + bearishSignals;
  
  if (bullishSignals >= 3 && bullishSignals > bearishSignals) {
    signal = 'BULLISH';
    confidence = Math.min(0.6 + (bullishSignals - 3) * 0.1, 0.9);
    reasoning.push(`Strong bullish consensus: ${bullishSignals} bullish vs ${bearishSignals} bearish signals`);
  } else if (bearishSignals >= 3 && bearishSignals > bullishSignals) {
    signal = 'BEARISH';
    confidence = Math.min(0.6 + (bearishSignals - 3) * 0.1, 0.9);
    reasoning.push(`Strong bearish consensus: ${bearishSignals} bearish vs ${bullishSignals} bullish signals`);
  } else if (totalSignals > 0) {
    // Mixed signals
    signal = 'NEUTRAL';
    confidence = 0.5;
    reasoning.push(`Mixed signals: ${bullishSignals} bullish, ${bearishSignals} bearish - neutral stance`);
  } else {
    reasoning.push('Insufficient clear signals - neutral market conditions');
  }
  
  return {
    rsi,
    macd,
    bollinger,
    sma20,
    ema50,
    signal,
    confidence,
    reasoning
  };
}

/**
 * Calculate momentum score (rate of change)
 */
export function calculateMomentum(prices: number[], period: number = 14): number {
  if (prices.length < period + 1) return 0;
  
  const currentPrice = prices[prices.length - 1];
  const pastPrice = prices[prices.length - 1 - period];
  
  return ((currentPrice - pastPrice) / pastPrice) * 100;
}

/**
 * Detect support and resistance levels
 */
export function findSupportResistance(prices: number[]): {
  support: number;
  resistance: number;
} {
  if (prices.length < 20) {
    const current = prices[prices.length - 1];
    return { support: current * 0.95, resistance: current * 1.05 };
  }
  
  // Simple approach: use recent high/low
  const recentPrices = prices.slice(-20);
  const support = Math.min(...recentPrices);
  const resistance = Math.max(...recentPrices);
  
  return { support, resistance };
}

// Wrapper types and functions for agents
export interface TechnicalSignal {
  recommendation: 'BUY' | 'SELL' | 'HOLD';
  confidence: number; // 0-100
  reasoning: string;
  rsi: number;
  macd: { MACD: number; signal: number; histogram: number };
  bollinger: { upper: number; middle: number; lower: number };
}

export function calculateTechnicalIndicators(priceHistory: Array<{ timestamp: number; price: number }>) {
  const prices = priceHistory.map(p => p.price);
  return calculateIndicators(prices);
}

export function generateTradingSignal(indicators: TechnicalAnalysis, currentPrice: number): TechnicalSignal {
  const signals: Array<{ signal: 'BUY' | 'SELL' | 'HOLD'; weight: number; reason: string }> = [];
  
  // RSI signals
  if (indicators.rsi < 30) {
    signals.push({ signal: 'BUY', weight: 35, reason: 'RSI oversold' });
  } else if (indicators.rsi > 70) {
    signals.push({ signal: 'SELL', weight: 35, reason: 'RSI overbought' });
  }
  
  // MACD signals
  const macdHist = indicators.macd.histogram ?? 0;
  if (macdHist > 0) {
    signals.push({ signal: 'BUY', weight: 30, reason: 'MACD bullish' });
  } else if (macdHist < 0) {
    signals.push({ signal: 'SELL', weight: 30, reason: 'MACD bearish' });
  }
  
  // Bollinger Band signals
  if (currentPrice < indicators.bollinger.lower) {
    signals.push({ signal: 'BUY', weight: 25, reason: 'Price below lower Bollinger' });
  } else if (currentPrice > indicators.bollinger.upper) {
    signals.push({ signal: 'SELL', weight: 25, reason: 'Price above upper Bollinger' });
  }
  
  // Calculate weighted recommendation
  const buyWeight = signals.filter(s => s.signal === 'BUY').reduce((sum, s) => sum + s.weight, 0);
  const sellWeight = signals.filter(s => s.signal === 'SELL').reduce((sum, s) => sum + s.weight, 0);
  
  let recommendation: 'BUY' | 'SELL' | 'HOLD';
  let confidence: number;
  
  if (buyWeight > sellWeight + 20) {
    recommendation = 'BUY';
    confidence = Math.min(100, buyWeight);
  } else if (sellWeight > buyWeight + 20) {
    recommendation = 'SELL';
    confidence = Math.min(100, sellWeight);
  } else {
    recommendation = 'HOLD';
    confidence = 50;
  }
  
  const reasoning = signals.map(s => s.reason).join(', ');
  
  return { 
    recommendation, 
    confidence, 
    reasoning,
    rsi: indicators.rsi,
    macd: indicators.macd,
    bollinger: indicators.bollinger
  };
}
