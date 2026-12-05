/**
 * Market Agent - Analyzes price data and technical indicators
 * 
 * Uses:
 * - Multi-source price fetcher
 * - Technical indicators (RSI, MACD, Bollinger Bands)
 * - GPT-4 for natural language reasoning about market conditions
 */

import { ChatOpenAI } from '@langchain/openai';
import type { InvestigationState, AgentReport, AgentEvidence } from './types';
import { getCurrentPrice, getHistoricalPrices } from '../tools/price-tools';
import { calculateTechnicalIndicators, generateTradingSignal, type TechnicalAnalysis } from '../analysis/indicators';

/**
 * Market agent node - analyzes current market conditions
 */
export async function marketAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  console.log('🔵 Market Agent: Starting analysis...');
  
  const evidence: AgentEvidence[] = [];
  const errors: string[] = [...state.errors];
  
  try {
    // 1. Fetch current price
    const currentPrice = await getCurrentPrice(state.tokenSymbol);
    if (!currentPrice) {
      errors.push('Market Agent: Failed to fetch current price');
      return { 
        errors,
        marketReport: createErrorReport('market', 'Failed to fetch price data')
      };
    }
    
    evidence.push({
      type: 'price',
      value: currentPrice,
      source: 'Multi-source price fetcher',
      observedAt: new Date().toISOString()
    });
    
    // 2. Fetch historical prices (7 days)
    const priceHistory = await getHistoricalPrices(state.tokenSymbol, 168); // 7 days hourly
    if (!priceHistory || priceHistory.length === 0) {
      errors.push('Market Agent: Failed to fetch historical prices');
      return { 
        currentPrice,
        errors,
        marketReport: createErrorReport('market', 'Insufficient historical data')
      };
    }
    
    // 3. Calculate technical indicators
    const indicators = calculateTechnicalIndicators(priceHistory);
    
    evidence.push({
      type: 'technical',
      value: indicators.rsi,
      source: 'RSI Indicator',
      observedAt: new Date().toISOString()
    });
    
    evidence.push({
      type: 'technical',
      value: indicators.macd.MACD,
      source: 'MACD Indicator',
      observedAt: new Date().toISOString()
    });
    
    // 4. Generate trading signal
    const signal = generateTradingSignal(indicators, currentPrice);
    
    evidence.push({
      type: 'technical',
      value: signal.recommendation,
      source: 'Multi-indicator signal',
      observedAt: new Date().toISOString()
    });
    
    // 5. Use GPT-4 to explain the market conditions
    const llm = new ChatOpenAI({
      modelName: 'gpt-4',
      temperature: 0.3,
      openAIApiKey: process.env.OPENAI_API_KEY
    });
    
    const prompt = `You are a DeFi market analyst. Analyze the following market data for ${state.tokenSymbol}:

Current Price: $${currentPrice}
RSI: ${indicators.rsi.toFixed(2)}
MACD: ${indicators.macd.MACD.toFixed(2)}
MACD Signal: ${indicators.macd.signal.toFixed(2)}
MACD Histogram: ${indicators.macd.histogram.toFixed(2)}
Bollinger Upper: $${indicators.bollinger.upper.toFixed(2)}
Bollinger Middle: $${indicators.bollinger.middle.toFixed(2)}
Bollinger Lower: $${indicators.bollinger.lower.toFixed(2)}

Technical Signal: ${signal.recommendation} (${signal.confidence}% confidence)
Reasoning: ${signal.reasoning}

Provide a concise market analysis (2-3 sentences) that explains:
1. Current market momentum
2. Key technical patterns
3. Market risk level (Low/Medium/High)

Be direct and evidence-based. Use actual numbers from the data.`;

    const response = await llm.invoke(prompt);
    const reasoning = typeof response.content === 'string' 
      ? response.content 
      : JSON.stringify(response.content);
    
    // 6. Build market report
    const marketReport: AgentReport = {
      role: 'market',
      recommendation: signal.recommendation === 'BUY' ? 'APPROVE' : 
                     signal.recommendation === 'SELL' ? 'REJECT' : 'INVESTIGATE',
      confidence: signal.confidence,
      riskScore: calculateMarketRisk(indicators, signal),
      reasoning,
      evidence,
      timestamp: new Date().toISOString()
    };
    
    console.log(`🔵 Market Agent: ${marketReport.recommendation} (${marketReport.confidence}% confidence)`);
    
    return {
      currentPrice,
      priceHistory,
      technicalSignal: signal,
      marketReport,
      errors
    };
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error('🔴 Market Agent error:', errorMsg);
    errors.push(`Market Agent: ${errorMsg}`);
    
    return {
      errors,
      marketReport: createErrorReport('market', errorMsg)
    };
  }
}

/**
 * Calculate market risk score (0-100, higher = riskier)
 */
function calculateMarketRisk(
  indicators: TechnicalAnalysis,
  signal: ReturnType<typeof generateTradingSignal>
): number {
  let risk = 50; // Start neutral
  
  // RSI extreme values increase risk
  if (indicators.rsi > 70) risk += 15;
  if (indicators.rsi < 30) risk += 15;
  
  // Strong divergence between MACD and signal
  const macdDiv = Math.abs(indicators.macd.MACD - indicators.macd.signal);
  if (macdDiv > 10) risk += 10;
  
  // Low confidence increases risk
  if (signal.confidence < 50) risk += 20;
  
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
