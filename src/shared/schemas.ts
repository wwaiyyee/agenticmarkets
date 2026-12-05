import { z } from "zod";

export const SCHEMA_VERSION = "1.0.0" as const;

export const NetworkSchema = z.enum(["ethereum-sepolia", "hedera-testnet"]);
export const ExecutionModeSchema = z.enum(["USER_SIGNED", "AGENT_AUTONOMOUS"]);
export const ProvenanceSchema = z.enum(["LIVE", "TEST_FIXTURE"]);
export const LiveProvenanceSchema = z.literal("LIVE");

export const AgentRoleSchema = z.enum([
  "market",
  "security",
  "liquidity",
  "redteam",
  "simulation",
  "decision",
]);

export const EvmAddressSchema = z.string().regex(/^0x[a-fA-F0-9]{40}$/, "Expected 0x-prefixed 40-hex EVM address");
export const HederaAccountIdSchema = z.string().regex(/^\d+\.\d+\.\d+$/, "Expected Hedera entity ID (0.0.x)");
export const ActorIdentifierSchema = z.union([EvmAddressSchema, HederaAccountIdSchema]);
export const TokenIdentifierSchema = z.union([EvmAddressSchema, HederaAccountIdSchema, z.literal("HBAR")]);

export const PositiveIntegerStringSchema = z.string().regex(/^[1-9]\d*$/, "Expected positive integer string");
export const NonNegativeIntegerStringSchema = z.string().regex(/^(0|[1-9]\d*)$/, "Expected non-negative integer string");
export const DecimalStringSchema = z.string().regex(/^-?(0|[1-9]\d*)(\.\d+)?$/, "Expected decimal string");
export const Sha256HexSchema = z.string().regex(/^[a-f0-9]{64}$/, "Expected lowercase 64-hex SHA-256 digest");
export const BlockHashSchema = z.string().regex(/^0x[a-fA-F0-9]{64}$/, "Expected 0x-prefixed 32-byte block hash");
export const HexSignatureSchema = z.string().regex(/^0x[a-fA-F0-9]+$/, "Expected 0x-prefixed hex signature");
export const UtcIsoTimestampSchema = z.string().datetime({ offset: true });
export const HcsConsensusTimestampSchema = z
  .string()
  .regex(/^\d+\.\d{9}$/, "Expected exact seconds.nanoseconds HCS timestamp");

export const TradeRequestSchema = z
  .object({
    investigationId: z.string().min(1),
    userAddress: EvmAddressSchema,
    network: NetworkSchema,
    executionMode: ExecutionModeSchema,
    tokenIn: TokenIdentifierSchema,
    tokenOut: TokenIdentifierSchema,
    amountIn: PositiveIntegerStringSchema,
    slippageBps: z.number().int().min(1).max(5000),
    createdAt: UtcIsoTimestampSchema,
    schemaVersion: z.literal(SCHEMA_VERSION),
  })
  .superRefine((value, ctx) => {
    const expectedMode = value.network === "ethereum-sepolia" ? "USER_SIGNED" : "AGENT_AUTONOMOUS";
    if (value.executionMode !== expectedMode) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["executionMode"],
        message: `Network ${value.network} requires executionMode ${expectedMode}`,
      });
    }
    if (value.tokenIn.toLowerCase() === value.tokenOut.toLowerCase()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tokenOut"],
        message: "tokenIn and tokenOut must be distinct",
      });
    }
    const validateAssetForNetwork = (token: string, field: "tokenIn" | "tokenOut") => {
      if (value.network === "ethereum-sepolia" && !EvmAddressSchema.safeParse(token).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: "Ethereum Sepolia trades require 0x token contract addresses",
        });
      }
      if (
        value.network === "hedera-testnet" &&
        token !== "HBAR" &&
        !HederaAccountIdSchema.safeParse(token).success &&
        !EvmAddressSchema.safeParse(token).success
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: "Hedera Testnet trades require HBAR, 0.0.x token IDs, or 0x EVM token addresses",
        });
      }
    };
    validateAssetForNetwork(value.tokenIn, "tokenIn");
    validateAssetForNetwork(value.tokenOut, "tokenOut");
  });

export const AgentIdentitySchema = z.object({
  ensName: z.string().min(1),
  role: AgentRoleSchema,
  capabilities: z.array(z.string().min(1)),
  version: z.string().min(1),
  signingAddress: EvmAddressSchema,
  resolverAddress: EvmAddressSchema,
  chainId: z.number().int().positive(),
  resolvedAtBlock: NonNegativeIntegerStringSchema,
  blockHash: BlockHashSchema,
  provenance: ProvenanceSchema,
});

export const EvidenceRefSchema = z
  .object({
    sourceId: z.string().min(1),
    observedAt: UtcIsoTimestampSchema,
    reference: z.string().min(1).optional(),
    payloadDigest: Sha256HexSchema,
    evidenceType: z.string().min(1),
    status: z.enum(["VERIFIED", "MISSING", "STALE", "UNAVAILABLE"]),
    unavailableReason: z.string().min(1).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.status !== "VERIFIED" && !value.unavailableReason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["unavailableReason"],
        message: "Non-verified evidence must include an explicit unavailableReason",
      });
    }
  });

export const Eip712DomainSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  chainId: z.number().int().positive(),
  verifyingContract: EvmAddressSchema.optional(),
});

export const AgentReportSchema = z.object({
  investigationId: z.string().min(1),
  reportId: z.string().min(1),
  identitySnapshot: AgentIdentitySchema,
  role: AgentRoleSchema,
  riskScore: z.number().int().min(0).max(100).nullable(),
  evidence: z.array(EvidenceRefSchema),
  summary: z.string().min(1),
  criticalFlags: z.array(z.string().min(1)),
  schemaVersion: z.literal(SCHEMA_VERSION),
  provenance: ProvenanceSchema,
});

export const SignedReportSchema = z.object({
  report: AgentReportSchema,
  reportHash: Sha256HexSchema,
  predictionHash: Sha256HexSchema.optional(),
  nonce: NonNegativeIntegerStringSchema,
  eip712Domain: Eip712DomainSchema,
  signature: HexSignatureSchema,
});

export const PredictionSchema = z.object({
  predictionId: z.string().min(1),
  investigationId: z.string().min(1),
  agent: AgentIdentitySchema,
  network: NetworkSchema,
  pair: z.string().min(1),
  source: z.string().min(1),
  methodVersion: z.string().min(1),
  baselinePrice: DecimalStringSchema,
  lowerBound: DecimalStringSchema,
  upperBound: DecimalStringSchema,
  pBps: z.number().int().min(0).max(10000),
  commitDeadline: UtcIsoTimestampSchema,
  observationStart: UtcIsoTimestampSchema,
  observationEnd: UtcIsoTimestampSchema,
  outcomeTolerance: DecimalStringSchema,
  samplingRule: z.string().min(1),
  schemaVersion: z.literal(SCHEMA_VERSION),
  provenance: ProvenanceSchema,
});

export const SignedPredictionSchema = z.object({
  prediction: PredictionSchema,
  reportDigest: Sha256HexSchema,
  predictionHash: Sha256HexSchema,
  nonce: NonNegativeIntegerStringSchema,
  eip712Domain: Eip712DomainSchema,
  signature: HexSignatureSchema,
});

export const SwapQuoteSchema = z.object({
  quoteId: z.string().min(1),
  provenance: ProvenanceSchema,
  network: NetworkSchema,
  provider: z.string().min(1),
  routeSummary: z.string().min(1),
  actor: ActorIdentifierSchema,
  tokenIn: TokenIdentifierSchema,
  tokenOut: TokenIdentifierSchema,
  amountIn: PositiveIntegerStringSchema,
  expectedOut: PositiveIntegerStringSchema,
  minOut: PositiveIntegerStringSchema,
  priceImpactBps: z.number().int().nullable(),
  feeAmount: DecimalStringSchema.nullable(),
  feeUnit: z.string().min(1).nullable(),
  createdAt: UtcIsoTimestampSchema,
  expiresAt: UtcIsoTimestampSchema,
  routeDigest: Sha256HexSchema,
});

export const HcsEventTypeSchema = z.enum([
  "REPORT_COMMITTED",
  "PREDICTION_COMMITTED",
  "DECISION_FINALIZED",
  "TRADE_EXECUTED",
  "TRADE_FAILED",
  "PREDICTION_REVEALED",
  "OUTCOME_EVALUATED",
  "EXPIRED_UNREVEALED",
]);

export const CommitmentReceiptSchema = z.object({
  eventId: z.string().min(1),
  eventType: HcsEventTypeSchema,
  topicId: HederaAccountIdSchema,
  sequenceNumber: NonNegativeIntegerStringSchema,
  consensusTimestamp: HcsConsensusTimestampSchema,
  transactionId: z.string().min(1),
  messageHash: Sha256HexSchema,
  state: z.enum(["SUBMITTED", "VERIFIED", "FAILED"]),
  provenance: ProvenanceSchema,
});

export const AuditReceiptSchema = CommitmentReceiptSchema;

export const ReportSlotSchema = z.union([
  SignedReportSchema,
  z.object({
    role: AgentRoleSchema,
    status: z.enum(["FAILED", "UNAVAILABLE"]),
    reason: z.string().min(1),
  }),
]);

export const InvestigationReportSchema = z.object({
  requestId: z.string().min(1),
  provenance: ProvenanceSchema,
  reportVersion: z.literal(SCHEMA_VERSION),
  roster: z.array(AgentIdentitySchema),
  slots: z.object({
    market: ReportSlotSchema,
    security: ReportSlotSchema,
    liquidity: ReportSlotSchema,
    redteam: ReportSlotSchema,
    simulation: ReportSlotSchema,
    decision: ReportSlotSchema,
  }),
  quote: z.union([
    SwapQuoteSchema,
    z.object({
      status: z.literal("UNAVAILABLE"),
      reason: z.string().min(1),
    }),
  ]),
  evidence: z.array(EvidenceRefSchema),
  commitment: z.union([
    CommitmentReceiptSchema,
    z.object({
      status: z.enum(["NOT_COMMITTED", "FAILED"]),
      reason: z.string().min(1),
    }),
  ]),
  findings: z.array(z.string().min(1)),
  createdAt: UtcIsoTimestampSchema,
  completedAt: UtcIsoTimestampSchema.optional(),
});

export const PolicyDecisionValueSchema = z.enum(["APPROVE", "REVIEW", "REJECT"]);

export const PolicyDecisionSchema = z.object({
  investigationId: z.string().min(1),
  reportHash: Sha256HexSchema,
  policyVersion: z.string().min(1),
  decision: PolicyDecisionValueSchema,
  weightedRiskScore: z.number().int().min(0).max(100).nullable(),
  reasons: z.array(z.string().min(1)),
  quoteId: z.string().min(1).optional(),
  approvedMaxAmountIn: PositiveIntegerStringSchema.optional(),
  approvedMinOut: PositiveIntegerStringSchema.optional(),
  approvedSlippageBps: z.number().int().min(1).max(5000).optional(),
  createdAt: UtcIsoTimestampSchema,
  provenance: ProvenanceSchema,
});

export const ApprovedTradeIntentSchema = z.object({
  intentId: z.string().min(1),
  investigationId: z.string().min(1),
  decisionHash: Sha256HexSchema,
  reportHash: Sha256HexSchema,
  auditProofRef: z.string().min(1),
  policyVersion: z.string().min(1),
  actor: ActorIdentifierSchema,
  network: NetworkSchema,
  chainId: z.union([z.literal(11155111), z.literal(296)]),
  tokenIn: TokenIdentifierSchema,
  tokenOut: TokenIdentifierSchema,
  amountIn: PositiveIntegerStringSchema,
  minOut: PositiveIntegerStringSchema,
  slippageBps: z.number().int().min(1).max(5000),
  recipient: ActorIdentifierSchema,
  allowlistedRouter: ActorIdentifierSchema,
  quoteId: z.string().min(1),
  quoteDigest: Sha256HexSchema,
  expiresAt: UtcIsoTimestampSchema,
  executionMode: ExecutionModeSchema,
  provenance: LiveProvenanceSchema,
});

export const UnsignedTransactionSchema = z
  .object({
    intentId: z.string().min(1),
    network: NetworkSchema,
    chainId: z.union([z.literal(11155111), z.literal(296)]),
    actionType: z.enum(["APPROVAL", "PERMIT", "SWAP"]),
    target: EvmAddressSchema,
    calldata: HexSignatureSchema.optional(),
    typedData: z.record(z.string(), z.unknown()).optional(),
    value: NonNegativeIntegerStringSchema,
    from: EvmAddressSchema,
    deadline: NonNegativeIntegerStringSchema,
  })
  .superRefine((value, ctx) => {
    if (!value.calldata && !value.typedData) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["calldata"],
        message: "UnsignedTransaction requires either calldata or typedData",
      });
    }
  });

export const ExecutionReceiptSchema = z.object({
  executionId: z.string().min(1),
  intentId: z.string().min(1),
  network: NetworkSchema,
  transactionRef: z.string().min(1),
  status: z.enum(["CONFIRMED", "FAILED", "REVERTED", "UNKNOWN"]),
  sender: ActorIdentifierSchema,
  recipient: ActorIdentifierSchema,
  actualAmountIn: NonNegativeIntegerStringSchema.optional(),
  actualAmountOut: NonNegativeIntegerStringSchema.optional(),
  feeAmount: DecimalStringSchema.optional(),
  feeUnit: z.string().min(1).optional(),
  blockOrConsensusRef: z.string().min(1).optional(),
  verified: z.boolean(),
  failureReason: z.string().min(1).optional(),
  provenance: ProvenanceSchema,
});

export const ObservedOutcomeSchema = z.object({
  predictionId: z.string().min(1),
  sourceEvidence: EvidenceRefSchema,
  observedAt: UtcIsoTimestampSchema,
  observedPrice: DecimalStringSchema.nullable(),
  status: z.enum(["VALID", "INVALID", "UNAVAILABLE"]),
  binaryOutcome: z.union([z.literal(0), z.literal(1)]).nullable(),
  reason: z.string().min(1).optional(),
  provenance: ProvenanceSchema,
});

export const EvaluationCoverageSchema = z.object({
  totalCommitted: z.number().int().min(0),
  evaluated: z.number().int().min(0),
  invalid: z.number().int().min(0),
  unavailable: z.number().int().min(0),
  unrevealed: z.number().int().min(0),
});

export const EvaluationResultSchema = z.object({
  evaluationId: z.string().min(1),
  predictionId: z.string().min(1),
  status: z.enum(["EVALUATED", "INVALID", "OUTCOME_UNAVAILABLE", "EXPIRED_UNREVEALED"]),
  brierScore: DecimalStringSchema.nullable(),
  identitySnapshot: AgentIdentitySchema,
  evaluatedAt: UtcIsoTimestampSchema,
  evidenceDigest: Sha256HexSchema,
  coverage: EvaluationCoverageSchema,
  provenance: ProvenanceSchema,
});

export const VerificationResultSchema = z.object({
  predictionId: z.string().min(1),
  revealedPayload: SignedPredictionSchema.nullable(),
  salt: Sha256HexSchema.nullable(),
  commitmentReceipt: CommitmentReceiptSchema,
  hashMatches: z.boolean(),
  signatureValid: z.boolean().nullable(),
  timestampValid: z.boolean(),
  finalStatus: z.enum(["VERIFIED", "PENDING", "INVALID", "EXPIRED_UNREVEALED"]),
  reasons: z.array(z.string().min(1)),
  provenance: ProvenanceSchema,
});

export const InvestigationStateSchema = z.enum([
  "CREATED",
  "DISCOVERING",
  "INVESTIGATING",
  "COMMITTING",
  "REVIEWING",
  "SIMULATING",
  "DECIDING",
  "COMPLETED",
  "ERROR",
]);

export const ExecutionStateSchema = z.enum([
  "NOT_REQUESTED",
  "ELIGIBLE",
  "PREPARED",
  "SUBMITTED",
  "CONFIRMED",
  "BLOCKED",
  "EXPIRED",
  "FAILED",
  "UNKNOWN",
]);

export const PredictionStateSchema = z.enum([
  "PRIVATE_PENDING",
  "COMMIT_SUBMITTED",
  "COMMITTED",
  "EVALUATION_DUE",
  "REVEALED",
  "EVALUATED",
  "EXPIRED_UNREVEALED",
  "INVALID",
  "OUTCOME_UNAVAILABLE",
]);
