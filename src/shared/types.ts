import type { z } from "zod";
import {
  AgentIdentitySchema,
  AgentReportSchema,
  AgentRoleSchema,
  ApprovedTradeIntentSchema,
  AuditReceiptSchema,
  CommitmentReceiptSchema,
  Eip712DomainSchema,
  EvaluationCoverageSchema,
  EvaluationResultSchema,
  EvidenceRefSchema,
  ExecutionModeSchema,
  ExecutionReceiptSchema,
  ExecutionStateSchema,
  HcsEventTypeSchema,
  InvestigationReportSchema,
  InvestigationStateSchema,
  NetworkSchema,
  ObservedOutcomeSchema,
  PolicyDecisionSchema,
  PolicyDecisionValueSchema,
  PredictionSchema,
  PredictionStateSchema,
  ProvenanceSchema,
  ReportSlotSchema,
  SignedPredictionSchema,
  SignedReportSchema,
  SwapQuoteSchema,
  TradeRequestSchema,
  UnsignedTransactionSchema,
  VerificationResultSchema,
} from "./schemas";

export type Network = z.infer<typeof NetworkSchema>;
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;
export type Provenance = z.infer<typeof ProvenanceSchema>;
export type AgentRole = z.infer<typeof AgentRoleSchema>;
export type TradeRequest = z.infer<typeof TradeRequestSchema>;
export type AgentIdentity = z.infer<typeof AgentIdentitySchema>;
export type EvidenceRef = z.infer<typeof EvidenceRefSchema>;
export type Eip712Domain = z.infer<typeof Eip712DomainSchema>;
export type AgentReport = z.infer<typeof AgentReportSchema>;
export type SignedReport = z.infer<typeof SignedReportSchema>;
export type Prediction = z.infer<typeof PredictionSchema>;
export type SignedPrediction = z.infer<typeof SignedPredictionSchema>;
export type SwapQuote = z.infer<typeof SwapQuoteSchema>;
export type HcsEventType = z.infer<typeof HcsEventTypeSchema>;
export type CommitmentReceipt = z.infer<typeof CommitmentReceiptSchema>;
export type AuditReceipt = z.infer<typeof AuditReceiptSchema>;
export type ReportSlot = z.infer<typeof ReportSlotSchema>;
export type InvestigationReport = z.infer<typeof InvestigationReportSchema>;
export type PolicyDecisionValue = z.infer<typeof PolicyDecisionValueSchema>;
export type PolicyDecision = z.infer<typeof PolicyDecisionSchema>;
export type ApprovedTradeIntent = z.infer<typeof ApprovedTradeIntentSchema>;
export type UnsignedTransaction = z.infer<typeof UnsignedTransactionSchema>;
export type ExecutionReceipt = z.infer<typeof ExecutionReceiptSchema>;
export type ObservedOutcome = z.infer<typeof ObservedOutcomeSchema>;
export type EvaluationCoverage = z.infer<typeof EvaluationCoverageSchema>;
export type EvaluationResult = z.infer<typeof EvaluationResultSchema>;
export type VerificationResult = z.infer<typeof VerificationResultSchema>;
export type InvestigationState = z.infer<typeof InvestigationStateSchema>;
export type ExecutionState = z.infer<typeof ExecutionStateSchema>;
export type PredictionState = z.infer<typeof PredictionStateSchema>;
