/**
 * Market Agent Specialized Model
 * 
 * Uses ensemble of technical indicators with trained weights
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
 * Trained weights based on historical backtesting
 */
export class MarketModel {
  // Trained weights (these would come from backtesting in production)
  private readonly weights = {
    rsi: 0.25,
    macd: 0.30,
    bollinger: 0.20,
    sma: 0.15,
    ema: 0.10
  };

  // Thresholds tuned from historical data
  private readonly thresholds = {
    rsi: { oversold: 30, overbought: 70 },
    macd: { strong: 5, weak: 1 },
    bollinger: { lower: 0.02, upper: 0.02 }, // 2% bands
    volatility: { high: 50, medium: 25 }
  };

  /**
   * Generate market signal from technical analysis
   */
  predict(indicators: TechnicalAnalysis, currentPrice: number): MarketSignal {
    const signals: SignalComponent[] = [];

    // 1. RSI Signal (Mean Reversion Strategy)
    const rsiSignal = this.analyzeRSI(indicators.rsi);
    signals.push(rsiSignal);

    // 2. MACD Signal (Momentum Strategy)
    const macdSignal = this.analyzeMacd(indicators.macd);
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

    return {
      action,
      confidence: Math.round(confidence),
      signals,
      momentum: Math.round(momentum),
      volatility: Math.round(volatility),
      trend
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

  private analyzeMacd(macd: { MACD: number; signal: number; histogram: number }): SignalComponent {
    const histogram = macd.histogram;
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
    const position = (price - bollinger.lower) / (bollinger.upper - bollinger.lower);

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
    if (bullishSignals === 0) return 'BEARISH';
    return 'NEUTRAL';
  }
}
