import { describe, expect, it } from "vitest";
import { canonicalizeJson, computePredictionCommitmentHash, sha256Hex } from "@/shared/canonical";
import {
  AgentIdentitySchema,
  AgentReportSchema,
  ApprovedTradeIntentSchema,
  CommitmentReceiptSchema,
  EvaluationResultSchema,
  EvidenceRefSchema,
  ExecutionReceiptSchema,
  InvestigationReportSchema,
  ObservedOutcomeSchema,
  PolicyDecisionSchema,
  PredictionSchema,
  SignedPredictionSchema,
  SignedReportSchema,
  SwapQuoteSchema,
  TradeRequestSchema,
  UnsignedTransactionSchema,
  VerificationResultSchema,
} from "@/shared/schemas";
import {
  fixtureAgentIdentity,
  fixtureAgentReport,
  fixtureCommitmentReceipt,
  fixtureCommitmentVector,
  fixtureEvaluationResult,
  fixtureExecutionReceipt,
  fixtureHederaTradeRequest,
  fixtureInvestigationReport,
  fixtureLiveApprovedIntent,
  fixtureObservedOutcome,
  fixturePolicyDecision,
  fixturePrediction,
  fixtureSepoliaTradeRequest,
  fixtureSignedPrediction,
  fixtureSignedReport,
  fixtureSwapQuote,
  fixtureUnsignedTransaction,
  fixtureVerificationResult,
} from "../fixtures/contracts";

describe("BASE-02 shared schemas and canonical vectors", () => {
  it("validates all shared contract fixtures", () => {
    expect(() => TradeRequestSchema.parse(fixtureSepoliaTradeRequest)).not.toThrow();
    expect(() => TradeRequestSchema.parse(fixtureHederaTradeRequest)).not.toThrow();
    expect(() => AgentIdentitySchema.parse(fixtureAgentIdentity)).not.toThrow();
    expect(() => AgentReportSchema.parse(fixtureAgentReport)).not.toThrow();
    expect(() => SignedReportSchema.parse(fixtureSignedReport)).not.toThrow();
    expect(() => PredictionSchema.parse(fixturePrediction)).not.toThrow();
    expect(() => SignedPredictionSchema.parse(fixtureSignedPrediction)).not.toThrow();
    expect(() => SwapQuoteSchema.parse(fixtureSwapQuote)).not.toThrow();
    expect(() => CommitmentReceiptSchema.parse(fixtureCommitmentReceipt)).not.toThrow();
    expect(() => InvestigationReportSchema.parse(fixtureInvestigationReport)).not.toThrow();
    expect(() => PolicyDecisionSchema.parse(fixturePolicyDecision)).not.toThrow();
    expect(() => ApprovedTradeIntentSchema.parse(fixtureLiveApprovedIntent)).not.toThrow();
    expect(() => UnsignedTransactionSchema.parse(fixtureUnsignedTransaction)).not.toThrow();
    expect(() => ExecutionReceiptSchema.parse(fixtureExecutionReceipt)).not.toThrow();
    expect(() => ObservedOutcomeSchema.parse(fixtureObservedOutcome)).not.toThrow();
    expect(() => EvaluationResultSchema.parse(fixtureEvaluationResult)).not.toThrow();
    expect(() => VerificationResultSchema.parse(fixtureVerificationResult)).not.toThrow();
  });

  it("enforces TradeRequest network, mode, distinct tokens, and raw amount invariants", () => {
    expect(
      TradeRequestSchema.safeParse({
        ...fixtureSepoliaTradeRequest,
        executionMode: "AGENT_AUTONOMOUS",
      }).success,
    ).toBe(false);

    expect(
      TradeRequestSchema.safeParse({
        ...fixtureSepoliaTradeRequest,
        tokenOut: fixtureSepoliaTradeRequest.tokenIn,
      }).success,
    ).toBe(false);

    expect(
      TradeRequestSchema.safeParse({
        ...fixtureHederaTradeRequest,
        amountIn: "1.5",
      }).success,
    ).toBe(false);
  });

  it("requires LIVE provenance for ApprovedTradeIntent and reasons for non-verified evidence", () => {
    expect(
      ApprovedTradeIntentSchema.safeParse({
        ...fixtureLiveApprovedIntent,
        provenance: "TEST_FIXTURE",
      }).success,
    ).toBe(false);

    expect(
      EvidenceRefSchema.safeParse({
        ...fixtureAgentReport.evidence[0],
        status: "UNAVAILABLE",
      }).success,
    ).toBe(false);
  });

  it("produces deterministic RFC 8785 canonical JSON and commitment hashes", () => {
    const first = canonicalizeJson({ b: 2, a: { y: true, x: "hi" } });
    const second = canonicalizeJson({ a: { x: "hi", y: true }, b: 2 });
    expect(first).toBe('{"a":{"x":"hi","y":true},"b":2}');
    expect(first).toBe(second);
    expect(sha256Hex(first)).toMatch(/^[a-f0-9]{64}$/);

    const recomputed = computePredictionCommitmentHash(
      fixtureCommitmentVector.signedPrediction,
      fixtureCommitmentVector.salt,
    );
    expect(recomputed).toBe(fixtureCommitmentVector.expectedCommitmentHash);
    expect(recomputed).toBe(fixtureCommitmentReceipt.messageHash);

    expect(() => canonicalizeJson({ bad: undefined })).toThrow();
    expect(() => canonicalizeJson({ bad: 1n })).toThrow();
    expect(() => computePredictionCommitmentHash(fixtureSignedPrediction, "bad-salt")).toThrow();
  });
});
