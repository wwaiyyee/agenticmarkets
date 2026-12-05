/**
 * Market Agent Specialized Model
 * 
 * Uses ensemble of technical indicators with fixed heuristic weights
 * No GPT-4 - pure quantitative analysis
 */

import type { TechnicalAnalysis } from '../analysis/indicators';

export interface MarketSignal {
  action: 'BUY' | 'SELL' | 'HOLD';
  confidence: number; // 0-100
  signals: SignalComponent[];
  momentum: number; // -100 to 100
  volatility: number; // 0-100
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  volumeConfirmed: boolean; // NEW: Is price move backed by volume?
  dataQuality: 'HIGH' | 'MEDIUM' | 'LOW'; // NEW: Data freshness/reliability
  warnings: string[]; // NEW: Specific warnings
}

export interface SignalComponent {
  indicator: string;
  value: number;
  signal: 'BUY' | 'SELL' | 'NEUTRAL';
  weight: number;
  confidence: number;
}

/**
 * Specialized Market Model - Ensemble Technical Analysis
 * Fixed weights; no training or backtest evidence is claimed
 */
export class MarketModel {
  // Heuristic weights (not learned parameters)
  private readonly weights = {
    rsi: 0.25,
    macd: 0.30,
    bollinger: 0.20,
    sma: 0.15,
    ema: 0.10
  };

  // Configured heuristic thresholds
  private readonly thresholds = {
    rsi: { oversold: 30, overbought: 70 },
    macd: { strong: 0.005, weak: 0.001 },
    bollinger: { lower: 0.02, upper: 0.02 }, // 2% bands
    volatility: { high: 50, medium: 25 }
  };

  /**
   * Generate market signal from technical analysis
   * @param indicators Technical analysis results
   * @param currentPrice Current market price
   * @param volume24h Optional 24h volume for validation
   * @param priceHistory Optional price history for trend analysis
   */
  predict(
    indicators: TechnicalAnalysis, 
    currentPrice: number,
    volume24h?: number,
    priceHistory?: number[]
  ): MarketSignal {
    const signals: SignalComponent[] = [];

    // 1. RSI Signal (Mean Reversion Strategy)
    const rsiSignal = this.analyzeRSI(indicators.rsi);
    signals.push(rsiSignal);

    // 2. MACD Signal (Momentum Strategy)
    const macdSignal = this.analyzeMacd(indicators.macd, currentPrice);
    signals.push(macdSignal);

    // 3. Bollinger Bands Signal (Volatility Breakout)
    const bollingerSignal = this.analyzeBollinger(indicators.bollinger, currentPrice);
    signals.push(bollingerSignal);

    // 4. SMA Trend Signal
    const smaSignal = this.analyzeSMA(indicators.sma20, currentPrice);
    signals.push(smaSignal);

    // 5. EMA Momentum Signal
    const emaSignal = this.analyzeEMA(indicators.ema50, currentPrice);
    signals.push(emaSignal);

    // Calculate weighted score
    const buyScore = signals
      .filter(s => s.signal === 'BUY')
      .reduce((sum, s) => sum + s.weight * s.confidence, 0);

    const sellScore = signals
      .filter(s => s.signal === 'SELL')
      .reduce((sum, s) => sum + s.weight * s.confidence, 0);

    // Determine action
    let action: 'BUY' | 'SELL' | 'HOLD';
    let confidence: number;

    if (buyScore > sellScore * 1.5) {
      action = 'BUY';
      confidence = Math.min(100, buyScore);
    } else if (sellScore > buyScore * 1.5) {
      action = 'SELL';
      confidence = Math.min(100, sellScore);
    } else {
      action = 'HOLD';
      confidence = 50 - Math.abs(buyScore - sellScore);
    }

    // Calculate momentum (-100 to 100)
    const momentum = buyScore - sellScore;

    // Calculate volatility score
    const volatility = this.calculateVolatility(indicators);

    // Determine trend
    const trend = this.determineTrend(indicators, currentPrice);

    // NEW: Volume validation
    const volumeConfirmed = this.validateVolume(volume24h, priceHistory);
    const warnings: string[] = [];
    
    if (!volumeConfirmed) {
      warnings.push(volume24h === undefined ? 'Trading volume unavailable - signal is unconfirmed' : 'Low trading volume - price signals may be unreliable');
      confidence *= 0.8; // Reduce confidence by 20%
    }

    // NEW: Data quality check
    const dataQuality = this.assessDataQuality(indicators, priceHistory);
    
    if (dataQuality === 'MEDIUM') {
      confidence *= 0.9;
      warnings.push('Limited historical data - reduced confidence');
    } else if (dataQuality === 'LOW') {
      confidence *= 0.7;
      warnings.push('Insufficient data for reliable analysis');
    }

    // NEW: Volatility adjustment (high volatility = less reliable)
    if (volatility > 50) {
      confidence *= 0.85;
      warnings.push(`High volatility (${volatility}) - increased uncertainty`);
    }

    return {
      action,
      confidence: Math.round(confidence),
      signals,
      momentum: Math.round(momentum),
      volatility: Math.round(volatility),
      trend,
      volumeConfirmed,
      dataQuality,
      warnings
    };
  }

  private analyzeRSI(rsi: number): SignalComponent {
    const { oversold, overbought } = this.thresholds.rsi;
    
    let signal: 'BUY' | 'SELL' | 'NEUTRAL';
    let confidence: number;

    if (rsi < oversold) {
      signal = 'BUY';
      confidence = (oversold - rsi) / oversold * 100;
    } else if (rsi > overbought) {
      signal = 'SELL';
      confidence = (rsi - overbought) / (100 - overbought) * 100;
    } else {
      signal = 'NEUTRAL';
      confidence = 50;
    }

    return {
      indicator: 'RSI',
      value: rsi,
      signal,
      weight: this.weights.rsi,
      confidence: Math.min(100, confidence)
    };
  }

  private analyzeMacd(macd: { MACD: number; signal: number; histogram: number }, price: number): SignalComponent {
    const histogram = macd.histogram / price; // Dimensionless; independent of token price scale
    const { strong, weak } = this.thresholds.macd;

    let signal: 'BUY' | 'SELL' | 'NEUTRAL';
    let confidence: number;

    if (histogram > weak) {
      signal = 'BUY';
      confidence = Math.min(100, (Math.abs(histogram) / strong) * 100);
    } else if (histogram < -weak) {
      signal = 'SELL';
      confidence = Math.min(100, (Math.abs(histogram) / strong) * 100);
    } else {
      signal = 'NEUTRAL';
      confidence = 50;
    }

    return {
      indicator: 'MACD',
      value: histogram,
      signal,
      weight: this.weights.macd,
      confidence
    };
  }

  private analyzeBollinger(
    bollinger: { upper: number; middle: number; lower: number },
    price: number
  ): SignalComponent {
    const position = bollinger.upper === bollinger.lower ? 0.5 : (price - bollinger.lower) / (bollinger.upper - bollinger.lower);

    let signal: 'BUY' | 'SELL' | 'NEUTRAL';
    let confidence: number;

    if (position < 0.2) {
      // Price near lower band
      signal = 'BUY';
      confidence = (0.2 - position) / 0.2 * 100;
    } else if (position > 0.8) {
      // Price near upper band
      signal = 'SELL';
      confidence = (position - 0.8) / 0.2 * 100;
    } else {
      signal = 'NEUTRAL';
      confidence = 50;
    }

    return {
      indicator: 'Bollinger',
      value: position,
      signal,
      weight: this.weights.bollinger,
      confidence: Math.min(100, confidence)
    };
  }

  private analyzeSMA(sma: number, price: number): SignalComponent {
    const diff = (price - sma) / sma;

    let signal: 'BUY' | 'SELL' | 'NEUTRAL';
    let confidence: number;

    if (diff > 0.02) {
      signal = 'BUY';
      confidence = Math.min(100, Math.abs(diff) * 500);
    } else if (diff < -0.02) {
      signal = 'SELL';
      confidence = Math.min(100, Math.abs(diff) * 500);
    } else {
      signal = 'NEUTRAL';
      confidence = 50;
    }

    return {
      indicator: 'SMA20',
      value: diff,
      signal,
      weight: this.weights.sma,
      confidence
    };
  }

  private analyzeEMA(ema: number, price: number): SignalComponent {
    const diff = (price - ema) / ema;

    let signal: 'BUY' | 'SELL' | 'NEUTRAL';
    let confidence: number;

    if (diff > 0.03) {
      signal = 'BUY';
      confidence = Math.min(100, Math.abs(diff) * 333);
    } else if (diff < -0.03) {
      signal = 'SELL';
      confidence = Math.min(100, Math.abs(diff) * 333);
    } else {
      signal = 'NEUTRAL';
      confidence = 50;
    }

    return {
      indicator: 'EMA50',
      value: diff,
      signal,
      weight: this.weights.ema,
      confidence
    };
  }

  private calculateVolatility(indicators: TechnicalAnalysis): number {
    // Normalize to 0-100 scale
    const bandwidth = (indicators.bollinger.upper - indicators.bollinger.lower) / 
                      indicators.bollinger.middle;
    return Math.min(100, bandwidth * 1000);
  }

  private determineTrend(indicators: TechnicalAnalysis, price: number): 'BULLISH' | 'BEARISH' | 'NEUTRAL' {
    const smaAbove = price > indicators.sma20;
    const emaAbove = price > indicators.ema50;
    const macdPositive = indicators.macd.histogram > 0;

    const bullishSignals = [smaAbove, emaAbove, macdPositive].filter(Boolean).length;

    if (bullishSignals >= 2) return 'BULLISH';
    const bearishSignals = [price < indicators.sma20, price < indicators.ema50, indicators.macd.histogram < 0].filter(Boolean).length;
    if (bearishSignals >= 2) return 'BEARISH';
    return 'NEUTRAL';
  }

  /**
   * SMART: Validate volume supports price move
   */
  private validateVolume(volume24h?: number, priceHistory?: number[]): boolean {
    if (volume24h === undefined || !priceHistory || priceHistory.length < 7) return false;
    const recentPrices = priceHistory.slice(-24);
    const avgPrice = recentPrices.reduce((a, b) => a + b, 0) / recentPrices.length;
    const priceVolatility = Math.abs(priceHistory[priceHistory.length - 1] - avgPrice) / avgPrice;
    if (priceVolatility > 0.05) return volume24h > 10000;
    return true;
  }

  /**
   * SMART: Assess data quality
   */
  private assessDataQuality(indicators: TechnicalAnalysis, priceHistory?: number[]): 'HIGH' | 'MEDIUM' | 'LOW' {
    let quality = 0;
    if (Number.isFinite(indicators.rsi) && indicators.rsi >= 0 && indicators.rsi <= 100) quality += 20;
    if (Number.isFinite(indicators.macd.MACD)) quality += 20;
    if (indicators.bollinger.upper > 0) quality += 20;
    if (indicators.sma20 > 0) quality += 20;
    if (indicators.ema50 > 0) quality += 20;
    if (priceHistory) {
      if (priceHistory.length >= 168) quality += 20;
      else if (priceHistory.length >= 72) quality += 10;
    }
    if (quality >= 80) return 'HIGH';
    if (quality >= 50) return 'MEDIUM';
    return 'LOW';
  }
}
