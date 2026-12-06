import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { InvestigationResult } from "../agents/investigation-graph";
import type { EconomicAnalysis } from "../economics/profitability";
import type { AgentIdentity } from "@/shared/types";

export const FinalInvestigationReportSchema = z.object({
  reportVersion: z.string().min(1),
  investigationId: z.string().min(1),
  createdAt: z.string().datetime({ offset: true }),
  investigationStatus: z.string().min(1),
  request: z.object({
    tokenSymbol: z.string().min(1),
    tokenAddress: z.string().min(1),
    chainId: z.number().int(),
    quoteExpiry: z.string().optional(),
  }),
  proposedExecutionRoute: z.string(),
  agentRoster: z.array(z.object({
    role: z.string(),
    ensName: z.string(),
    signingAddress: z.string(),
    provenance: z.string(),
  })),
  individualFindings: z.record(z.string(), z.unknown()),
  redTeamChallenges: z.array(z.unknown()),
  simulationResults: z.unknown(),
  economicAnalysis: z.unknown().optional(),
  riskScore: z.number().nullable(),
  finalSystemDecision: z.enum(["APPROVE", "REVIEW", "REJECT"]),
  decisionJustification: z.array(z.string()),
  conditionsAndUnresolvedIssues: z.array(z.string()),
  predictionReferences: z.array(z.string()),
  signatureVerificationStatus: z.record(z.string(), z.string()),
  hederaAuditProofStatus: z.string(),
  reinvestigationRounds: z.number().int().min(0),
  agentMessageCount: z.number().int().min(0),
  reportHash: z.string().regex(/^[a-f0-9]{64}$/),
  markdownSummary: z.string().min(1),
}).strict();

export type FinalInvestigationReport = z.infer<typeof FinalInvestigationReportSchema>;

export function buildFinalInvestigationReport(params: {
  investigationId: string;
  result: InvestigationResult;
  agentRoster?: readonly AgentIdentity[];
  economicAnalysis?: EconomicAnalysis;
  hederaAuditProofStatus?: string;
  quoteExpiry?: string;
  proposedExecutionRoute?: string;
  predictionReferences?: string[];
  nowIso?: string;
}): FinalInvestigationReport {
  const { result } = params;
  const createdAt = params.nowIso ?? result.policy.timestamp;
  const finalSystemDecision = result.policy.decision;

  const signatureVerificationStatus: Record<string, string> = {};
  for (const role of ["market", "security", "liquidity", "redteam", "simulation", "decision"] as const) {
    signatureVerificationStatus[role] = result.reportIdentities?.[role]?.status ?? "UNVERIFIED";
  }

  const individualFindings = {
    market: result.marketReport ?? null,
    security: result.securityReport ?? null,
    liquidity: result.liquidityReport ?? null,
    redteam: result.redteamReport ?? null,
    simulation: result.simulationReport ?? null,
    decision: result.decisionReport ?? null,
  };

  const conditionsAndUnresolvedIssues = [
    ...result.policy.missingEvidence,
    ...result.policy.executionBlockers,
    ...(result.redTeamChallenges ?? [])
      .filter(c => c.resolutionStatus !== "ADDRESSED")
      .map(c => `Challenge ${c.challengeId} (${c.severity}): ${c.description}`),
  ];

  const markdownSummary = [
    `# AURA Investigation Report — ${result.tokenSymbol} (Chain ${result.chainId})`,
    `- **Investigation ID:** \`${params.investigationId}\``,
    `- **System Decision:** **${finalSystemDecision}** (Policy: ${result.policy.analysisRecommendation}, Risk Score: ${result.policy.score ?? "N/A"}/100)`,
    `- **Reinvestigation Rounds:** ${result.reinvestigationRound ?? 0} | **Peer Messages:** ${result.agentMessages?.length ?? 0}`,
    `- **Hedera Audit Status:** ${params.hederaAuditProofStatus ?? "PENDING_USER_CONSENT"}`,
    "",
    "## Key Justifications (Facts & Policy)",
    ...result.policy.reasons.map(r => `- ${r}`),
    "",
    "## Conditions & Unresolved Issues",
    ...(conditionsAndUnresolvedIssues.length > 0
      ? conditionsAndUnresolvedIssues.slice(0, 10).map(c => `- ${c}`)
      : ["- None"]),
    "",
    "> **Disclaimer:** This report separates observed evidence from model estimates. It is not a guarantee of profit or contract safety, and no transaction can execute without explicit user approval and verified audit/quote gates.",
  ].join("\n");

  const corePayload = {
    reportVersion: "final-report/1.0.0",
    investigationId: params.investigationId,
    createdAt,
    investigationStatus: finalSystemDecision === "REJECT" ? "REJECTED" : "REVIEW_REQUIRED",
    request: {
      tokenSymbol: result.tokenSymbol,
      tokenAddress: result.tokenAddress,
      chainId: result.chainId,
      ...(params.quoteExpiry ? { quoteExpiry: params.quoteExpiry } : {}),
    },
    proposedExecutionRoute: params.proposedExecutionRoute ?? "No verified route selected",
    agentRoster: (params.agentRoster ?? []).map(a => ({
      role: a.role,
      ensName: a.ensName,
      signingAddress: a.signingAddress,
      provenance: a.provenance,
    })),
    individualFindings,
    redTeamChallenges: result.redTeamChallenges ?? [],
    simulationResults: result.stressResults ?? null,
    ...(params.economicAnalysis ? { economicAnalysis: params.economicAnalysis } : {}),
    riskScore: result.policy.score ?? null,
    finalSystemDecision,
    decisionJustification: result.policy.reasons,
    conditionsAndUnresolvedIssues,
    predictionReferences: params.predictionReferences ?? [],
    signatureVerificationStatus,
    hederaAuditProofStatus: params.hederaAuditProofStatus ?? "NOT_RECORDED",
    reinvestigationRounds: result.reinvestigationRound ?? 0,
    agentMessageCount: result.agentMessages?.length ?? 0,
    markdownSummary,
  };

  const reportHash = sha256Hex(canonicalizeJson(JSON.parse(JSON.stringify(corePayload))));

  return FinalInvestigationReportSchema.parse({
    ...corePayload,
    reportHash,
  });
}
