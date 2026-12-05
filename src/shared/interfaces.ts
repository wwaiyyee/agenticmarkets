import type {
  AgentIdentity,
  AgentReport,
  ApprovedTradeIntent,
  AuditReceipt,
  CommitmentReceipt,
  EvaluationResult,
  ExecutionReceipt,
  InvestigationReport,
  Network,
  ObservedOutcome,
  PolicyDecision,
  Prediction,
  SignedPrediction,
  SignedReport,
  SwapQuote,
  TradeRequest,
  UnsignedTransaction,
  VerificationResult,
} from "./types";

export interface AIService {
  investigate(request: TradeRequest): Promise<InvestigationReport>;
  evaluatePolicy(report: InvestigationReport): PolicyDecision;
  evaluatePrediction(prediction: Prediction, outcome: ObservedOutcome): EvaluationResult;
}

export interface ENSService {
  discoverAgents(): Promise<AgentIdentity[]>;
  resolveAgent(name: string): Promise<AgentIdentity>;
  signReport(report: AgentReport): Promise<SignedReport>;
  verifySignature(report: SignedReport, identity: AgentIdentity): Promise<boolean>;
  // Historical lookup must use recorded block and confirm canonical block hash.
  resolveAgentAt(name: string, block: string): Promise<AgentIdentity>;
}

export interface Web3Service {
  getQuote(request: TradeRequest): Promise<SwapQuote>;
  commitPrediction(prediction: SignedPrediction): Promise<CommitmentReceipt>;
  recordDecision(decision: PolicyDecision): Promise<AuditReceipt>;
  prepareUserSwap(intent: ApprovedTradeIntent): Promise<UnsignedTransaction[]>;
  executeAgentSwap(intent: ApprovedTradeIntent): Promise<ExecutionReceipt>;
  verifyTransaction(network: Network, txId: string, intentId: string): Promise<ExecutionReceipt>;
  revealPrediction(predictionId: string): Promise<VerificationResult>;
  recordEvaluation(result: EvaluationResult): Promise<AuditReceipt>;
}
