import { fixtureAgentIdentity, fixtureAgentReport, fixtureSignedReport, fixtureSwapQuote, fixtureHederaTradeRequest } from "../fixtures/contracts";
import { StoredTradeResultSchema } from "@/lib/trade-analysis-schema";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { TradeAnalysisRecord } from "@/lib/trade-analysis-store";
export const FLOW_NOW = Date.parse("2026-12-06T00:00:00Z");
export function flowFixture(): TradeAnalysisRecord {
  const id = "a".repeat(64), timestamp = new Date(FLOW_NOW).toISOString();
  const request = { ...fixtureHederaTradeRequest, investigationId: id, createdAt: timestamp };
  const input = { network: "hedera-testnet" as const, tokenSymbol: "TEST", tokenOut: request.tokenOut, amountIn: request.amountIn, slippageBps: request.slippageBps };
  const roles = ["market", "security", "liquidity", "redteam", "simulation", "decision"] as const;
  const roster = roles.map((role, i) => ({ ...fixtureAgentIdentity, role, ensName: `${role}.test.eth`, signingAddress: `0x${String(i + 1).repeat(40)}`, provenance: "LIVE" as const }));
  const reports = Object.fromEntries(roles.map(role => [`${role}Report`, { role, status: "AVAILABLE", recommendation: "APPROVE", riskScore: 10, confidence: 50,
    method: "test-only", timestamp, reasoning: "Test-only findings", evidence: [{ value: "test-only source", source: "test", observedAt: timestamp, payloadDigest: "c".repeat(64) }] }]));
  const reportIdentities = Object.fromEntries(roster.map(identity => [identity.role, { status: "VERIFIED", signedReport: { ...fixtureSignedReport,
    report: { ...fixtureAgentReport, investigationId: id, role: identity.role, identitySnapshot: identity, provenance: "LIVE", summary: canonicalizeJson({ findings: reports[`${identity.role}Report`] }) } } }]));
  const result = StoredTradeResultSchema.parse({ analysis: { ...reports, reportIdentities, completedStages: [...roles, "policy"], errors: [],
    policy: { decision: "REVIEW", analysisRecommendation: "LOW_RISK", score: 10, executionEligible: false, executionBlockers: [], policyVersion: "test-only-policy", reasons: [] },
    stressResults: { total: 100, passed: 100, failed: 0, unavailable: 0, results: [], validation: { passed: 100, failed: 0, missingEvidence: 0, scenarioBreaches: 0, decisionReady: true } } },
    trade: { investigationId: id, request, roster, economicDecision: "PASS", economicReasons: [], executionAuthorized: false,
      quoteResult: { status: "AVAILABLE", quote: { ...fixtureSwapQuote, network: "hedera-testnet", actor: "0.0.2", tokenIn: request.tokenIn, tokenOut: request.tokenOut,
        amountIn: request.amountIn, createdAt: timestamp, expiresAt: new Date(FLOW_NOW + 30000).toISOString(), provenance: "LIVE" } } } });
  return { kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: id, userAddress: request.userAddress.toLowerCase(), network: request.network, createdAt: timestamp,
    request, input, inputHash: sha256Hex(canonicalizeJson(input)), leaseExpiresAt: new Date(FLOW_NOW + 180000).toISOString(), investigationState: "COMPLETED", executionState: "NOT_REQUESTED", predictionState: "PRIVATE_PENDING", result,
    review: { decision: "APPROVE", reviewedAt: timestamp, resultDigest: sha256Hex(canonicalizeJson(result)), authorizeAudit: true, authorizeExecution: true } };
}
