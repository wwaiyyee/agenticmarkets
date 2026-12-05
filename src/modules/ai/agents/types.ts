/**
 * LangGraph Agent Types for AURA Investigation System
 * 
 * Each agent produces a structured report with evidence and confidence
 */

import type { TechnicalSignal } from '../analysis/indicators';

/**
 * Shared state passed between agents in the LangGraph workflow
 */
export interface InvestigationState {
  // Input
  tokenSymbol: string;
  tokenAddress: string;
  chainId: number;
  
  // Market analysis
  currentPrice?: number;
  priceHistory?: Array<{ timestamp: number; price: number }>;
  technicalSignal?: TechnicalSignal;
  marketReport?: AgentReport;
  
  // Security analysis
  contractVerified?: boolean;
  securityWarnings?: string[];
  securityReport?: AgentReport;
  
  // Liquidity analysis
  poolLiquidity?: number;
  volume24h?: number;
  liquidityReport?: AgentReport;
  
  // Red-team analysis
  redTeamReport?: AgentReport;
  
  // Simulation
  simulationReport?: AgentReport;
  
  // Final decision
  decisionReport?: AgentReport;
  
  // Error handling
  errors: string[];
}

/**
 * Agent report structure matching shared schema
 */
export interface AgentReport {
  role: 'market' | 'security' | 'liquidity' | 'red-team' | 'simulation' | 'decision';
  recommendation: 'APPROVE' | 'REJECT' | 'INVESTIGATE';
  confidence: number; // 0-100
  riskScore: number; // 0-100
  reasoning: string;
  evidence: AgentEvidence[];
  timestamp: string;
}

/**
 * Evidence item with source
 */
export interface AgentEvidence {
  type: 'price' | 'technical' | 'contract' | 'liquidity' | 'simulation' | 'reasoning';
  value: string | number;
  source: string;
  observedAt: string;
}

/**
 * Agent node configuration
 */
export interface AgentNodeConfig {
  name: string;
  systemPrompt: string;
  tools: string[]; // Tool function names
  temperature: number;
  maxRetries: number;
}

/**
 * Tool execution result
 */
export interface ToolResult {
  success: boolean;
  data?: unknown;
  error?: string;
  source: string;
  timestamp: string;
}
