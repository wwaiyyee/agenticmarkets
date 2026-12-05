/* eslint-disable @typescript-eslint/no-unused-vars */
import type { Web3Service } from '@/shared/interfaces';
import type { 
  TradeRequest, 
  SwapQuote, 
  SignedPrediction,
  CommitmentReceipt,
  PolicyDecision,
  AuditReceipt,
  ApprovedTradeIntent,
  UnsignedTransaction,
  ExecutionReceipt,
  Network,
  VerificationResult,
  EvaluationResult
} from '@/shared/types';

/**
 * Stub Web3 Service - Used until Person 3 (Wendy) delivers real implementation
 * Logs warnings and returns consistent mock data
 */
export class StubWeb3Service implements Web3Service {
  async getQuote(request: TradeRequest): Promise<SwapQuote> {
    console.warn('⚠️  STUB: Using mock Web3 quote service');
    
    // Simple mock quote calculation
    // Assume ETH ≈ $3000, USDC = $1
    const amountIn = BigInt(request.amountIn);
    const mockPrice = 3000;
    const expectedOut = amountIn * BigInt(mockPrice);
    const slippage = BigInt(request.slippageBps);
    const minOut = expectedOut * (BigInt(10000) - slippage) / BigInt(10000);
    
    return {
      quoteId: `stub-quote-${Date.now()}`,
      provenance: 'LIVE',
      network: request.network,
      provider: 'uniswap_v3',
      routeSummary: 'direct',
      actor: request.userAddress,
      tokenIn: request.tokenIn,
      tokenOut: request.tokenOut,
      amountIn: request.amountIn,
      expectedOut: expectedOut.toString(),
      minOut: minOut.toString(),
      priceImpactBps: 50, // 0.5%
      feeAmount: '0.003',
      feeUnit: 'ETH',
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(), // 2 min
      routeDigest: `0xSTUB_ROUTE_${Date.now()}`
    };
  }
  
  async commitPrediction(_prediction: SignedPrediction): Promise<CommitmentReceipt> {
    console.warn('⚠️  STUB: Mock HCS prediction commitment');
    
    return {
      eventId: `stub-commit-${Date.now()}`,
      eventType: 'PREDICTION_COMMITTED',
      topicId: '0.0.STUB_TOPIC',
      sequenceNumber: Date.now().toString(),
      consensusTimestamp: new Date().toISOString(),
      transactionId: `0.0.STUB@${Date.now()}.${Math.random().toString().slice(2, 11)}`,
      messageHash: `0xSTUB_HASH_${Date.now()}`,
      state: 'VERIFIED',
      provenance: 'LIVE'
    };
  }
  
  async recordDecision(decision: PolicyDecision): Promise<AuditReceipt> {
    console.warn('⚠️  STUB: Mock HCS decision recording');
    
    return {
      eventId: `stub-decision-${Date.now()}`,
      eventType: 'DECISION_FINALIZED',
      topicId: '0.0.STUB_TOPIC',
      sequenceNumber: (Date.now() + 1).toString(),
      consensusTimestamp: new Date().toISOString(),
      transactionId: `0.0.STUB@${Date.now()}.${Math.random().toString().slice(2, 11)}`,
      messageHash: `0xSTUB_DECISION_${decision.decision}`,
      state: 'VERIFIED',
      provenance: 'LIVE'
    };
  }
  
  async prepareUserSwap(_intent: ApprovedTradeIntent): Promise<UnsignedTransaction[]> {
    console.warn('⚠️  STUB: Mock swap preparation - real implementation by Person 3');
    
    // Return empty array for now
    // Real implementation will return approval + swap transactions
    return [];
  }
  
  async executeAgentSwap(_intent: ApprovedTradeIntent): Promise<ExecutionReceipt> {
    console.warn('⚠️  STUB: Mock agent swap execution - real implementation by Person 3');
    
    throw new Error('STUB: Agent swap execution not available - awaiting Person 3 implementation');
  }
  
  async verifyTransaction(_network: Network, _txId: string, _intentId: string): Promise<ExecutionReceipt> {
    console.warn('⚠️  STUB: Mock transaction verification - real implementation by Person 3');
    
    throw new Error('STUB: Transaction verification not available - awaiting Person 3 implementation');
  }
  
  async revealPrediction(_predictionId: string): Promise<VerificationResult> {
    console.warn('⚠️  STUB: Mock prediction reveal - real implementation by Person 3');
    
    throw new Error('STUB: Prediction reveal not available - awaiting Person 3 implementation');
  }
  
  async recordEvaluation(result: EvaluationResult): Promise<AuditReceipt> {
    console.warn('⚠️  STUB: Mock evaluation recording');
    
    return {
      eventId: `stub-eval-${Date.now()}`,
      eventType: 'OUTCOME_EVALUATED',
      topicId: '0.0.STUB_TOPIC',
      sequenceNumber: (Date.now() + 2).toString(),
      consensusTimestamp: new Date().toISOString(),
      transactionId: `0.0.STUB@${Date.now()}.${Math.random().toString().slice(2, 11)}`,
      messageHash: `0xSTUB_EVAL_${result.evaluationId}`,
      state: 'VERIFIED',
      provenance: 'LIVE'
    };
  }
}

// Export singleton instance
export const stubWeb3Service = new StubWeb3Service();
