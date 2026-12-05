import { computePredictionCommitmentHash } from "@/shared/canonical";
import { SCHEMA_VERSION } from "@/shared/schemas";
import type {
  AgentIdentity,
  AgentReport,
  ApprovedTradeIntent,
  CommitmentReceipt,
  EvaluationResult,
  ExecutionReceipt,
  InvestigationReport,
  ObservedOutcome,
  PolicyDecision,
  Prediction,
  SignedPrediction,
  SignedReport,
  SwapQuote,
  TradeRequest,
  UnsignedTransaction,
  VerificationResult,
} from "@/shared/types";

const DIGEST_A = "a".repeat(64);
const DIGEST_B = "b".repeat(64);
const DIGEST_C = "c".repeat(64);
const DIGEST_D = "d".repeat(64);
const BLOCK_HASH = `0x${"e".repeat(64)}`;
const TEST_SIG = `0x${"12".repeat(65)}`;
const TEST_SALT = "0123456789abcdef".repeat(4);

export const fixtureAgentIdentity: AgentIdentity = {
  ensName: "market.aura-test.eth",
  role: "market",
  capabilities: ["price-context", "volatility", "forecast"],
  version: "1.0.0",
  signingAddress: "0x1111111111111111111111111111111111111111",
  resolverAddress: "0x2222222222222222222222222222222222222222",
  chainId: 11155111,
  resolvedAtBlock: "7123456",
  blockHash: BLOCK_HASH,
  provenance: "TEST_FIXTURE",
};

export const fixtureSepoliaTradeRequest: TradeRequest = {
  investigationId: "inv_test_sepolia_01",
  userAddress: "0x3333333333333333333333333333333333333333",
  network: "ethereum-sepolia",
  executionMode: "USER_SIGNED",
  tokenIn: "0x4444444444444444444444444444444444444444",
  tokenOut: "0x5555555555555555555555555555555555555555",
  amountIn: "1000000000000000000",
  slippageBps: 50,
  createdAt: "2026-12-05T10:00:00.000Z",
  schemaVersion: SCHEMA_VERSION,
};

export const fixtureHederaTradeRequest: TradeRequest = {
  investigationId: "inv_test_hedera_01",
  userAddress: "0x3333333333333333333333333333333333333333",
  network: "hedera-testnet",
  executionMode: "AGENT_AUTONOMOUS",
  tokenIn: "HBAR",
  tokenOut: "0.0.12345",
  amountIn: "500000000",
  slippageBps: 100,
  createdAt: "2026-12-05T10:00:00.000Z",
  schemaVersion: SCHEMA_VERSION,
};

export const fixtureAgentReport: AgentReport = {
  investigationId: fixtureSepoliaTradeRequest.investigationId,
  reportId: "rep_market_01",
  identitySnapshot: fixtureAgentIdentity,
  role: "market",
  riskScore: 24,
  evidence: [
    {
      sourceId: "test-price-feed",
      observedAt: "2026-12-05T10:00:00.000Z",
      reference: "block:7123456",
      payloadDigest: DIGEST_A,
      evidenceType: "SPOT_PRICE",
      status: "VERIFIED",
    },
  ],
  summary: "Test-only market summary.",
  criticalFlags: [],
  schemaVersion: SCHEMA_VERSION,
  provenance: "TEST_FIXTURE",
};

export const fixtureSignedReport: SignedReport = {
  report: fixtureAgentReport,
  reportHash: DIGEST_B,
  predictionHash: DIGEST_C,
  nonce: "1",
  eip712Domain: { name: "AURA", version: "1", chainId: 11155111 },
  signature: TEST_SIG,
};

export const fixturePrediction: Prediction = {
  predictionId: "pred_test_01",
  investigationId: fixtureSepoliaTradeRequest.investigationId,
  agent: fixtureAgentIdentity,
  network: "ethereum-sepolia",
  pair: "WETH/USDC",
  source: "test-price-feed",
  methodVersion: "1.0.0",
  baselinePrice: "3200.50",
  lowerBound: "3100.00",
  upperBound: "3300.00",
  pBps: 7500,
  commitDeadline: "2026-12-05T10:05:00.000Z",
  observationStart: "2026-12-05T10:05:00.000Z",
  observationEnd: "2026-12-05T10:35:00.000Z",
  outcomeTolerance: "0",
  samplingRule: "CLOSE_AT_OR_BEFORE_END",
  schemaVersion: SCHEMA_VERSION,
  provenance: "TEST_FIXTURE",
};

export const fixtureSignedPrediction: SignedPrediction = {
  prediction: fixturePrediction,
  reportDigest: DIGEST_B,
  predictionHash: DIGEST_C,
  nonce: "1",
  eip712Domain: { name: "AURA", version: "1", chainId: 11155111 },
  signature: TEST_SIG,
};

export const fixtureCommitmentVector = {
  signedPrediction: fixtureSignedPrediction,
  salt: TEST_SALT,
  expectedCommitmentHash: computePredictionCommitmentHash(fixtureSignedPrediction, TEST_SALT),
};

export const fixtureSwapQuote: SwapQuote = {
  quoteId: "quote_test_01",
  provenance: "TEST_FIXTURE",
  network: "ethereum-sepolia",
  provider: "uniswap-classic",
  routeSummary: "WETH -> USDC",
  actor: fixtureSepoliaTradeRequest.userAddress,
  tokenIn: fixtureSepoliaTradeRequest.tokenIn,
  tokenOut: fixtureSepoliaTradeRequest.tokenOut,
  amountIn: fixtureSepoliaTradeRequest.amountIn,
  expectedOut: "3200000000",
  minOut: "3184000000",
  priceImpactBps: 12,
  feeAmount: "3000000",
  feeUnit: "raw_token_in",
  createdAt: "2026-12-05T10:00:00.000Z",
  expiresAt: "2026-12-05T10:02:00.000Z",
  routeDigest: DIGEST_D,
};

export const fixtureCommitmentReceipt: CommitmentReceipt = {
  eventId: "evt_commit_01",
  eventType: "PREDICTION_COMMITTED",
  topicId: "0.0.99999",
  sequenceNumber: "42",
  consensusTimestamp: "1733392800.123456789",
  transactionId: "0.0.1001@1733392800.000000000",
  messageHash: fixtureCommitmentVector.expectedCommitmentHash,
  state: "VERIFIED",
  provenance: "TEST_FIXTURE",
};

export const fixtureInvestigationReport: InvestigationReport = {
  requestId: fixtureSepoliaTradeRequest.investigationId,
  provenance: "TEST_FIXTURE",
  reportVersion: SCHEMA_VERSION,
  roster: [fixtureAgentIdentity],
  slots: {
    market: fixtureSignedReport,
    security: { role: "security", status: "UNAVAILABLE", reason: "Fixture slot" },
    liquidity: { role: "liquidity", status: "UNAVAILABLE", reason: "Fixture slot" },
    redteam: { role: "redteam", status: "UNAVAILABLE", reason: "Fixture slot" },
    simulation: { role: "simulation", status: "UNAVAILABLE", reason: "Fixture slot" },
    decision: { role: "decision", status: "UNAVAILABLE", reason: "Fixture slot" },
  },
  quote: fixtureSwapQuote,
  evidence: fixtureAgentReport.evidence,
  commitment: fixtureCommitmentReceipt,
  findings: ["Fixture investigation"],
  createdAt: "2026-12-05T10:00:00.000Z",
};

export const fixturePolicyDecision: PolicyDecision = {
  investigationId: fixtureSepoliaTradeRequest.investigationId,
  reportHash: DIGEST_B,
  policyVersion: "1.0.0",
  decision: "REVIEW",
  weightedRiskScore: null,
  reasons: ["Incomplete fixture slots"],
  createdAt: "2026-12-05T10:01:00.000Z",
  provenance: "TEST_FIXTURE",
};

export const fixtureLiveApprovedIntent: ApprovedTradeIntent = {
  intentId: "intent_live_01",
  investigationId: fixtureSepoliaTradeRequest.investigationId,
  decisionHash: DIGEST_A,
  reportHash: DIGEST_B,
  auditProofRef: "0.0.99999#42",
  policyVersion: "1.0.0",
  actor: fixtureSepoliaTradeRequest.userAddress,
  network: "ethereum-sepolia",
  chainId: 11155111,
  tokenIn: fixtureSepoliaTradeRequest.tokenIn,
  tokenOut: fixtureSepoliaTradeRequest.tokenOut,
  amountIn: fixtureSepoliaTradeRequest.amountIn,
  minOut: fixtureSwapQuote.minOut,
  slippageBps: 50,
  recipient: fixtureSepoliaTradeRequest.userAddress,
  allowlistedRouter: "0x6666666666666666666666666666666666666666",
  quoteId: fixtureSwapQuote.quoteId,
  quoteDigest: fixtureSwapQuote.routeDigest,
  expiresAt: "2026-12-05T10:05:00.000Z",
  executionMode: "USER_SIGNED",
  provenance: "LIVE",
};

export const fixtureUnsignedTransaction: UnsignedTransaction = {
  intentId: fixtureLiveApprovedIntent.intentId,
  network: "ethereum-sepolia",
  chainId: 11155111,
  actionType: "SWAP",
  target: fixtureLiveApprovedIntent.allowlistedRouter,
  calldata: "0x12345678",
  value: "0",
  from: fixtureLiveApprovedIntent.actor,
  deadline: "1733393100",
};

export const fixtureExecutionReceipt: ExecutionReceipt = {
  executionId: "exec_test_01",
  intentId: fixtureLiveApprovedIntent.intentId,
  network: "ethereum-sepolia",
  transactionRef: BLOCK_HASH,
  status: "CONFIRMED",
  sender: fixtureLiveApprovedIntent.actor,
  recipient: fixtureLiveApprovedIntent.recipient,
  actualAmountIn: fixtureLiveApprovedIntent.amountIn,
  actualAmountOut: fixtureLiveApprovedIntent.minOut,
  feeAmount: "150000000000000",
  feeUnit: "wei",
  blockOrConsensusRef: "7123460",
  verified: true,
  provenance: "TEST_FIXTURE",
};

export const fixtureObservedOutcome: ObservedOutcome = {
  predictionId: fixturePrediction.predictionId,
  sourceEvidence: fixtureAgentReport.evidence[0],
  observedAt: "2026-12-05T10:35:00.000Z",
  observedPrice: "3210.00",
  status: "VALID",
  binaryOutcome: 1,
  provenance: "TEST_FIXTURE",
};

export const fixtureEvaluationResult: EvaluationResult = {
  evaluationId: "eval_test_01",
  predictionId: fixturePrediction.predictionId,
  status: "EVALUATED",
  brierScore: "0.0625",
  identitySnapshot: fixtureAgentIdentity,
  evaluatedAt: "2026-12-05T10:36:00.000Z",
  evidenceDigest: DIGEST_A,
  coverage: { totalCommitted: 1, evaluated: 1, invalid: 0, unavailable: 0, unrevealed: 0 },
  provenance: "TEST_FIXTURE",
};

export const fixtureVerificationResult: VerificationResult = {
  predictionId: fixturePrediction.predictionId,
  revealedPayload: fixtureSignedPrediction,
  salt: TEST_SALT,
  commitmentReceipt: fixtureCommitmentReceipt,
  hashMatches: true,
  signatureValid: true,
  timestampValid: true,
  finalStatus: "VERIFIED",
  reasons: [],
  provenance: "TEST_FIXTURE",
};
