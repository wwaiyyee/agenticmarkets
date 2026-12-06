/**
 * Policy Decision Transformation
 * 
 * Transforms AI module's internal PolicyDecision format
 * to the shared schema format required by Web3 service
 */

import "server-only";
import { sha256Hex, canonicalizeJson } from "@/shared/crypto";
import type { PolicyDecision as AIPolicyDecision } from "@/modules/ai/policy";
import type { PolicyDecision as SharedPolicyDecision } from "@/shared/types";
import type { InvestigationRecord } from "./investigation-store";

/**
 * Calculate report hash from agent reports
 * This creates a canonical digest of all investigation evidence
 */
export function calculateReportHash(record: InvestigationRecord): string {
  const reportData = {
    investigationId: record.investigationId,
    tokenSymbol: record.tokenSymbol,
    tokenAddress: record.tokenAddress,
    chainId: record.chainId,
    marketReport: record.marketReport,
    securityReport: record.securityReport,
    liquidityReport: record.liquidityReport,
    redteamReport: record.redteamReport,
    simulationReport: record.simulationReport,
    decisionReport: record.decisionReport,
  };
  
  return sha256Hex(canonicalizeJson(reportData));
}

/**
 * Transform AI policy decision to shared schema format
 * 
 * The AI module returns a rich internal policy with analysis details.
 * The Web3 service requires a simplified format with investigation context.
 */
export function transformPolicyForAudit(
  aiPolicy: AIPolicyDecision,
  investigationId: string,
  reportHash: string,
  quoteId?: string
): SharedPolicyDecision {
  return {
    investigationId,
    reportHash,
    policyVersion: aiPolicy.policyVersion,
    // AI policy only returns "REVIEW" | "REJECT", never "APPROVE"
    // This is intentional - no automatic approval, only human review or rejection
    decision: aiPolicy.decision,
    weightedRiskScore: aiPolicy.score ? Math.round(aiPolicy.score) : null,
    reasons: aiPolicy.reasons,
    quoteId,
    // Quote-specific fields can be added when quote integration is complete
    // approvedMaxAmountIn: quote?.amountIn,
    // approvedMinOut: quote?.minOut,
    // approvedSlippageBps: quote?.slippageBps,
    createdAt: aiPolicy.timestamp,
    provenance: "LIVE", // All investigation policies are live (not test fixtures)
  };
}
