/**
 * LangGraph Agent Types for AURA Investigation System
 * 
 * Each agent produces a structured report with evidence and confidence
 */

import type { LearnedPrediction } from '../models/pretrained-market';
import type { StressSummary } from '../simulation/engine';
import type { ObservationSet } from '../evidence';
import type { TechnicalSignal } from '../analysis/indicators';
import type { LiquidityIdentityResult } from '../liquidity-identity';
import type { ReportIdentity } from '../report-identity';
import type { AgentMessage } from '../communication/messages';
import type { InvestigationEvent } from '../communication/events';
import type { EvidenceRecord } from '../evidence-registry';
import type { RedTeamChallenge, StructuredAgentReport } from '../reports/agent-report';
import type { UsageMetrics } from '../providers/model';
import type { AgentIdentity } from '@/shared/types';

/**
 * Shared state passed between agents in the LangGraph workflow
 */
export interface InvestigationState {
  // Input
  tokenSymbol: string;
  tokenAddress: string;
  chainId: number;
  
  observations?: ObservationSet;
  analysisAt?: string;
  // Market analysis
  currentPrice?: number;
  priceHistory?: Array<{ timestamp: number; price: number }>;
  technicalSignal?: TechnicalSignal;
  marketReport?: AgentReport;
  learnedPrediction?: LearnedPrediction;
  
  // Security analysis
  contractVerified?: boolean;
  securityWarnings?: string[];
  securityReport?: AgentReport;
  
  // Liquidity analysis
  poolLiquidity?: number;
  volume24h?: number;
  liquidityReport?: AgentReport;
  liquidityIdentity?: LiquidityIdentityResult;
  reportIdentities?: Partial<Record<AgentReport["role"], ReportIdentity>>;
  
  // Red-team analysis
  redteamReport?: AgentReport;
  
  // Simulation
  simulationReport?: AgentReport;
  stressResults?: StressSummary;
  
  // Final decision
  decisionReport?: AgentReport;

  // Collaborative multi-agent state
  investigationId?: string;
  userAddress?: string;
  network?: 'hedera-testnet' | 'ethereum-sepolia';
  executionMode?: 'USER_SIGNED' | 'AGENT_AUTONOMOUS';
  agentIdentities?: AgentIdentity[];
  evidenceRegistry?: EvidenceRecord[];
  agentMessages?: AgentMessage[];
  reportVersions?: StructuredAgentReport[];
  pendingAgentRequests?: AgentMessage[];
  completedAgentRequests?: AgentMessage[];
  redTeamChallenges?: RedTeamChallenge[];
  unresolvedIssues?: string[];
  collaborationRound?: number;
  reinvestigationRound?: number;
  usageMetrics?: UsageMetrics;
  events?: InvestigationEvent[];
  
  // Error handling
  errors: string[];
}

/**
 * Internal analytical findings; explicitly mapped before shared ENS signing.
 */
export interface AgentReport {
  role: 'market' | 'security' | 'liquidity' | 'redteam' | 'simulation' | 'decision';
  recommendation: 'APPROVE' | 'REJECT' | 'INVESTIGATE';
  status: 'AVAILABLE' | 'PARTIAL' | 'UNAVAILABLE';
  method: string;
  confidence: number; // Heuristic strength, never a calibrated probability
  riskScore?: number; // 0-100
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
  blockRef?: string;
  payloadDigest?: string;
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
