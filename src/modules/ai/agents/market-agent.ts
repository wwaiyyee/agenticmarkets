/**
 * Market Agent - Analyzes price data and technical indicators
 * 
 * Uses SPECIALIZED MARKET MODEL (not generic GPT-4):
 * - Multi-source price fetcher
 * - Technical indicators (RSI, MACD, Bollinger Bands)
 * - Ensemble indicator weighting model
 */

import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { validateObservations } from '../evidence';
import { analysisTime, sourced, unavailable } from './report';
import { calculateIndicators, type TechnicalAnalysis } from '../analysis/indicators';
import { MarketModel } from '../models/market-model';

/**
 * Market agent node - analyzes current market conditions
 */
export async function marketAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🔵 Market Agent: Starting analysis...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  
  try {
    const observation = validateObservations(state.observations ?? {}, state, Date.parse(analysisTime(state))).market;
    if (!observation) return { marketReport: unavailable('market', 'Network-bound price history unavailable.', state) };
    const currentPrice = observation.priceUsd;
    const priceHistory = observation.history;
    evidence.push(sourced('price', currentPrice, observation));

    // 3. Calculate technical indicators
    const indicators = calculateIndicators(priceHistory.map(p => p.price));
    
    evidence.push({
      type: 'technical',
      value: indicators.rsi,
      source: 'RSI Indicator',
      observedAt: observation.observedAt
    });
    
    evidence.push({
      type: 'technical',
      value: indicators.macd.MACD,
      source: 'MACD Indicator',
      observedAt: observation.observedAt
    });
    
    // 4. Fetch volume24h (use pool data or fallback to 0)
    const volume24h = observation.volume24hUsd;
    
    // 5. Use SPECIALIZED MARKET MODEL with SMART features
    const model = new MarketModel();
    const signal = model.predict(
      indicators, 
      currentPrice,
      volume24h,
      priceHistory.map(p => p.price)
    );
    
    evidence.push({
      type: 'technical',
      value: signal.action,
      source: 'Market Model Ensemble (SMART)',
      observedAt: observation.observedAt
    });
    
    // Add SMART warnings if present
    if (signal.warnings && signal.warnings.length > 0) {
      signal.warnings.forEach(warning => {
        evidence.push({
          type: 'reasoning',
          value: warning,
          source: 'SMART Volume Validation',
          observedAt: observation.observedAt
        });
      });
    }
    
    // Build detailed reasoning from model signals
    const reasoning = buildReasoning(signal);
    
    // 7. Build market report
    const marketReport: AgentReport = {
      role: 'market', status: 'AVAILABLE', method: 'technical-heuristic/v2',
      recommendation: signal.action === 'BUY' ? 'APPROVE' : 
                     signal.action === 'SELL' ? 'REJECT' : 'INVESTIGATE',
      confidence: signal.confidence,
      riskScore: calculateMarketRisk(indicators, signal),
      reasoning,
      evidence,
      timestamp: analysisTime(state)
    };
    
    console.log(`🔵 Market Agent: ${marketReport.recommendation} (${marketReport.confidence}% confidence, ${signal.trend} trend)`);
    
    return {
      currentPrice,
      priceHistory,
      technicalSignal: {
        recommendation: signal.action,
        confidence: signal.confidence,
        reasoning: signal.signals.map(s => `${s.indicator}: ${s.signal}`).join(', '),
        rsi: indicators.rsi,
        macd: indicators.macd,
        bollinger: indicators.bollinger
      },
      marketReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Market Agent error:', errorMsg);
    errors.push(`Market Agent: ${errorMsg}`);
    
    return {
      errors,
      marketReport: unavailable('market', 'Technical analysis unavailable: ' + errorMsg, state)
    };
  }
}

/**
 * Calculate market risk score (0-100, higher = riskier)
 */
function calculateMarketRisk(
  indicators: TechnicalAnalysis,
  signal: ReturnType<MarketModel['predict']>
): number {
  let risk = 50; // Start neutral
  
  // RSI extreme values increase risk
  if (indicators.rsi > 70) risk += 15;
  if (indicators.rsi < 30) risk += 15;
  
  // Strong divergence between MACD and signal
  const macdDiv = Math.abs(indicators.macd.MACD - indicators.macd.signal);
  if (macdDiv > 10) risk += 10;
  
  // High volatility increases risk
  if (signal.volatility > 60) risk += 15;
  
  // Low confidence increases risk
  if (signal.confidence < 50) risk += 20;
  
  return Math.min(100, Math.max(0, risk));
}

/**
 * Build detailed reasoning from model signals
 */
function buildReasoning(
  signal: ReturnType<MarketModel['predict']>
): string {
  const parts: string[] = [];
  
  // Trend analysis
  parts.push(`Market Trend: ${signal.trend} (momentum: ${signal.momentum > 0 ? '+' : ''}${signal.momentum.toFixed(0)})`);
  
  // Key indicators
  const topSignals = signal.signals
    .sort((a, b) => (b.weight * b.confidence) - (a.weight * a.confidence))
    .slice(0, 3);
  
  parts.push(`Top Signals: ${topSignals.map(s => 
    `${s.indicator} ${s.signal} (${s.confidence.toFixed(0)}%)`
  ).join(', ')}`);
  
  // Risk assessment
  const riskLevel = signal.volatility > 60 ? 'HIGH' : signal.volatility > 30 ? 'MEDIUM' : 'LOW';
  parts.push(`Volatility: ${signal.volatility.toFixed(0)}/100 (${riskLevel} risk)`);
  
  // Action recommendation
  parts.push(`Recommendation: ${signal.action} with ${signal.confidence}% confidence`);
  
  return parts.join('. ');
}
