import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { AgentReport, InvestigationState } from "../agents/types";
import { createAgentMessage, type AgentMessage } from "../communication/messages";
import { EvidenceRegistry, type EvidenceRecord } from "../evidence-registry";
import type { AIModelProvider, UsageMetrics } from "../providers/model";
import { AGENT_SYSTEM_PROMPTS, sanitizeUntrustedText } from "../prompts/system-prompts";
import type { RedTeamChallenge, StructuredAgentReport } from "../reports/agent-report";
import type { AgentIdentity } from "@/shared/types";

export function buildEvidenceRecordsFromObservations(
  state: InvestigationState,
  nowMs: number,
): EvidenceRecord[] {
  const registry = new EvidenceRegistry();
  const network = state.chainId === 296 ? "hedera-testnet" : "ethereum-sepolia";
  const retrievedAt = new Date(nowMs).toISOString();
  const obs = state.observations;
  if (!obs) return [];

  if (obs.market) {
    registry.register({
      evidenceId: `ev-market-${obs.market.payloadDigest.slice(0, 12)}`,
      source: obs.market.source,
      sourceType: "EXTERNAL_MARKET_DATA",
      network,
      tokenAddresses: [obs.market.tokenAddress],
      retrievedAt,
      observedAt: obs.market.observedAt,
      blockReference: obs.market.blockRef,
      relevantData: {
        priceUsd: obs.market.priceUsd,
        historyPoints: obs.market.history.length,
        volume24hUsd: obs.market.volume24hUsd ?? null,
      },
      units: "USD",
      freshnessStatus: "FRESH",
      verificationStatus: "VERIFIED",
      contentHash: obs.market.payloadDigest,
    });
  }

  if (obs.security) {
    registry.register({
      evidenceId: `ev-security-${obs.security.payloadDigest.slice(0, 12)}`,
      source: obs.security.source,
      sourceType: "VERIFIED_BLOCKCHAIN_DATA",
      network,
      tokenAddresses: [obs.security.tokenAddress],
      retrievedAt,
      observedAt: obs.security.observedAt,
      blockReference: obs.security.blockRef,
      relevantData: {
        verified: obs.security.verified,
        hasSourceCode: Boolean(obs.security.sourceCode),
        warnings: obs.security.warnings,
      },
      units: "boolean/flags",
      freshnessStatus: "FRESH",
      verificationStatus: obs.security.verified ? "VERIFIED" : "UNVERIFIED",
      contentHash: obs.security.payloadDigest,
    });
  }

  if (obs.hts) {
    registry.register({
      evidenceId: `ev-hts-${obs.hts.payloadDigest.slice(0, 12)}`,
      source: obs.hts.source,
      sourceType: "VERIFIED_BLOCKCHAIN_DATA",
      network: "hedera-testnet",
      tokenAddresses: [obs.hts.tokenAddress],
      retrievedAt,
      observedAt: obs.hts.observedAt,
      blockReference: obs.hts.blockRef,
      relevantData: {
        deleted: obs.hts.deleted,
        paused: obs.hts.paused,
        adminKey: obs.hts.adminKey,
        freezeKey: obs.hts.freezeKey,
        wipeKey: obs.hts.wipeKey,
        supplyKey: obs.hts.supplyKey,
      },
      units: "HTS flags",
      freshnessStatus: "FRESH",
      verificationStatus: "VERIFIED",
      contentHash: obs.hts.payloadDigest,
    });
  }

  if (obs.liquidity) {
    registry.register({
      evidenceId: `ev-liquidity-${obs.liquidity.payloadDigest.slice(0, 12)}`,
      source: obs.liquidity.source,
      sourceType: "VERIFIED_BLOCKCHAIN_DATA",
      network,
      tokenAddresses: [obs.liquidity.tokenAddress],
      retrievedAt,
      observedAt: obs.liquidity.observedAt,
      blockReference: obs.liquidity.blockRef,
      relevantData: {
        tvlUsd: obs.liquidity.tvlUsd,
        volume24hUsd: obs.liquidity.volume24hUsd,
        quotePriceImpactBps: obs.liquidity.quotePriceImpactBps ?? null,
      },
      units: "USD / bps",
      freshnessStatus: "FRESH",
      verificationStatus: "VERIFIED",
      contentHash: obs.liquidity.payloadDigest,
    });
  }

  if (obs.quote) {
    registry.register({
      evidenceId: `ev-quote-${obs.quote.quote.quoteId}`,
      source: obs.quote.quote.provider,
      sourceType: "EXECUTABLE_QUOTE",
      network,
      tokenAddresses: [obs.quote.quote.tokenIn, obs.quote.quote.tokenOut],
      retrievedAt,
      observedAt: obs.quote.observedAt,
      relevantData: {
        amountIn: obs.quote.quote.amountIn,
        expectedOut: obs.quote.quote.expectedOut,
        minOut: obs.quote.quote.minOut,
        priceImpactBps: obs.quote.quote.priceImpactBps ?? null,
        routeSummary: obs.quote.quote.routeSummary,
      },
      units: "raw token units",
      freshnessStatus: Date.parse(obs.quote.quote.expiresAt) > nowMs ? "FRESH" : "EXPIRED",
      verificationStatus: "VERIFIED",
    });
  }

  return registry.list();
}

export function toStructuredReport(
  report: AgentReport,
  params: {
    investigationId: string;
    version: number;
    evidenceRecords: readonly EvidenceRecord[];
    identities?: readonly AgentIdentity[];
    respondingToChallenges?: string[];
    requestedFollowUp?: string[];
    unresolvedIssues?: string[];
    assumptions?: string[];
  },
): StructuredAgentReport {
  const identity = params.identities?.find(a => a.role === report.role);
  const matchingEvidenceIds = params.evidenceRecords
    .filter(ev => {
      if (report.role === "market") return ev.evidenceId.startsWith("ev-market-");
      if (report.role === "security") return ev.evidenceId.startsWith("ev-security-") || ev.evidenceId.startsWith("ev-hts-");
      if (report.role === "liquidity") return ev.evidenceId.startsWith("ev-liquidity-") || ev.evidenceId.startsWith("ev-quote-");
      return true;
    })
    .map(ev => ev.evidenceId);

  const findings = report.evidence
    .map(e => `${e.type}: ${String(e.value)}`)
    .slice(0, 12);

  return {
    reportId: `${params.investigationId}:${report.role}:v${params.version}`,
    investigationId: params.investigationId,
    agentId: identity?.ensName ?? `aura-${report.role}-agent`,
    ...(identity?.ensName ? { agentENSName: identity.ensName } : {}),
    agentRole: report.role,
    version: params.version,
    status: report.status,
    summary: report.reasoning,
    findings: findings.length > 0 ? findings : [report.reasoning],
    evidenceIds: matchingEvidenceIds,
    assumptions: params.assumptions ?? [
      "Deterministic quantitative baseline; no unverified external claims assumed.",
    ],
    ...(report.riskScore !== undefined ? { riskScore: report.riskScore } : {}),
    confidence: report.confidence,
    recommendation: report.recommendation,
    unresolvedIssues: params.unresolvedIssues ?? (report.status !== "AVAILABLE" ? [report.reasoning] : []),
    requestedFollowUp: params.requestedFollowUp ?? [],
    respondingToChallenges: params.respondingToChallenges ?? [],
    createdAt: report.timestamp,
    updatedAt: report.timestamp,
  };
}

const PeerInsightSchema = z.object({
  peerInsight: z.string().min(1).max(400),
  additionalAssumption: z.string().min(1).max(300).optional(),
  followUpRequest: z.string().min(1).max(300).optional(),
});

export async function runCollaborationRound(
  state: InvestigationState,
  params: {
    investigationId: string;
    nowIso: string;
    modelProvider?: AIModelProvider;
    usageMetrics?: UsageMetrics;
    signal?: AbortSignal;
  },
): Promise<{
  messages: AgentMessage[];
  pendingRequests: AgentMessage[];
}> {
  const messages: AgentMessage[] = [];
  const pendingRequests: AgentMessage[] = [];
  const evidenceIds = (state.evidenceRegistry ?? []).map(e => e.evidenceId);
  const reportIds = (state.reportVersions ?? []).map(r => r.reportId);

  // Market -> Liquidity / Simulation
  if (state.marketReport) {
    const marketRisk = state.marketReport.riskScore;
    const marketRiskText = marketRisk === undefined ? "unavailable" : `${marketRisk}/100`;
    if (marketRisk === undefined || marketRisk >= 40 || state.marketReport.recommendation !== "APPROVE") {
      const req = createAgentMessage({
        investigationId: params.investigationId,
        fromAgent: "market",
        toAgent: "liquidity",
        messageType: "REQUEST",
        content: `Market risk is ${marketRiskText} (${state.marketReport.recommendation}). Verify whether pool depth and slippage tolerances remain sufficient under elevated volatility.`,
        evidenceIds: evidenceIds.filter(id => id.startsWith("ev-market-")),
        referencedReportIds: reportIds.filter(id => id.includes(":market:")),
        requestedAction: "Confirm quote price impact and pool depth against market volatility.",
        priority: marketRisk === undefined || marketRisk >= 65 ? "HIGH" : "MEDIUM",
        createdAt: params.nowIso,
      });
      messages.push(req);
      pendingRequests.push(req);
    } else {
      messages.push(createAgentMessage({
        investigationId: params.investigationId,
        fromAgent: "market",
        toAgent: "simulation",
        messageType: "FINDING",
        content: `Market baseline is ${state.marketReport.recommendation} (risk ${marketRisk}/100). Forwarded for scenario stress testing.`,
        evidenceIds: evidenceIds.filter(id => id.startsWith("ev-market-")),
        referencedReportIds: reportIds.filter(id => id.includes(":market:")),
        priority: "LOW",
        createdAt: params.nowIso,
      }));
    }
  }

  // Security -> Liquidity
  if (state.securityReport) {
    const hasSecurityConcerns =
      state.contractVerified === false ||
      (state.securityWarnings?.length ?? 0) > 0 ||
      state.securityReport.recommendation !== "APPROVE";
    if (hasSecurityConcerns) {
      const warn = createAgentMessage({
        investigationId: params.investigationId,
        fromAgent: "security",
        toAgent: "liquidity",
        messageType: "WARNING",
        content: `Security review flagged concerns (${state.securityReport.recommendation}): ${sanitizeUntrustedText(state.securityReport.reasoning, 260)}. Do not assume route safety.`,
        evidenceIds: evidenceIds.filter(id => id.startsWith("ev-security-") || id.startsWith("ev-hts-")),
        referencedReportIds: reportIds.filter(id => id.includes(":security:")),
        requestedAction: "Restrict route recommendations to verified allowlisted pools/routers only.",
        priority: state.securityReport.recommendation === "REJECT" ? "CRITICAL" : "HIGH",
        createdAt: params.nowIso,
      });
      messages.push(warn);
      pendingRequests.push(warn);
    }
  }

  // Liquidity -> Security & Market
  if (state.liquidityReport) {
    if (state.liquidityReport.status !== "AVAILABLE" || state.liquidityReport.recommendation !== "APPROVE") {
      const req = createAgentMessage({
        investigationId: params.investigationId,
        fromAgent: "liquidity",
        toAgent: "market",
        messageType: "FINDING",
        content: `Liquidity evaluation status=${state.liquidityReport.status}: ${sanitizeUntrustedText(state.liquidityReport.reasoning, 260)}`,
        evidenceIds: evidenceIds.filter(id => id.startsWith("ev-liquidity-") || id.startsWith("ev-quote-")),
        referencedReportIds: reportIds.filter(id => id.includes(":liquidity:")),
        priority: "MEDIUM",
        createdAt: params.nowIso,
      });
      messages.push(req);
    }
  }

  // Optional OpenAI-backed structured peer synthesis (only when configured)
  if (params.modelProvider?.isConfigured && params.usageMetrics && state.marketReport && state.liquidityReport) {
    const promptContext = JSON.stringify({
      tokenSymbol: sanitizeUntrustedText(state.tokenSymbol, 32),
      chainId: state.chainId,
      market: {
        status: state.marketReport.status,
        recommendation: state.marketReport.recommendation,
        riskScore: state.marketReport.riskScore,
        summary: sanitizeUntrustedText(state.marketReport.reasoning, 300),
      },
      security: state.securityReport
        ? {
            status: state.securityReport.status,
            recommendation: state.securityReport.recommendation,
            riskScore: state.securityReport.riskScore,
            summary: sanitizeUntrustedText(state.securityReport.reasoning, 300),
          }
        : null,
      liquidity: {
        status: state.liquidityReport.status,
        recommendation: state.liquidityReport.recommendation,
        riskScore: state.liquidityReport.riskScore,
        summary: sanitizeUntrustedText(state.liquidityReport.reasoning, 300),
      },
    });

    const llmResult = await params.modelProvider.invokeStructured(
      {
        systemPrompt: AGENT_SYSTEM_PROMPTS.liquidity,
        userPrompt: `Review peer specialist reports and summarize one concrete cross-agent liquidity/risk observation in JSON:\n${promptContext}`,
        schema: PeerInsightSchema,
        schemaName: "peer_collaboration_insight",
        signal: params.signal,
      },
      params.usageMetrics,
    );

    if (llmResult.ok) {
      messages.push(createAgentMessage({
        investigationId: params.investigationId,
        fromAgent: "liquidity",
        toAgent: "redteam",
        messageType: "SUMMARY",
        content: sanitizeUntrustedText(llmResult.data.peerInsight, 400),
        evidenceIds: evidenceIds.slice(0, 4),
        referencedReportIds: reportIds.slice(0, 3),
        ...(llmResult.data.followUpRequest ? { requestedAction: llmResult.data.followUpRequest } : {}),
        priority: "LOW",
        createdAt: params.nowIso,
      }));
    }
  }

  return { messages, pendingRequests };
}

export function buildRedTeamChallenges(
  state: InvestigationState,
  params: {
    investigationId: string;
    existingChallenges?: readonly RedTeamChallenge[];
    nowIso: string;
  },
): {
  challenges: RedTeamChallenge[];
  messages: AgentMessage[];
} {
  const existing = new Map((params.existingChallenges ?? []).map(c => [c.challengeId, c]));
  const challenges: RedTeamChallenge[] = [];
  const messages: AgentMessage[] = [];
  const evidenceIds = (state.evidenceRegistry ?? []).map(e => e.evidenceId);

  const registerChallenge = (candidate: Omit<RedTeamChallenge, "resolutionStatus">) => {
    const prev = existing.get(candidate.challengeId);
    // If previously addressed or marked unresolved, keep its terminal status; otherwise request reinvestigation.
    const resolutionStatus = prev && (prev.resolutionStatus === "ADDRESSED" || prev.resolutionStatus === "UNRESOLVED")
      ? prev.resolutionStatus
      : "REINVESTIGATION_REQUESTED";

    const challenge: RedTeamChallenge = {
      ...candidate,
      resolutionStatus,
      ...(prev?.resolutionNote ? { resolutionNote: prev.resolutionNote } : {}),
    };
    challenges.push(challenge);

    if (resolutionStatus === "REINVESTIGATION_REQUESTED") {
      messages.push(createAgentMessage({
        investigationId: params.investigationId,
        fromAgent: "redteam",
        toAgent: candidate.targetAgent,
        messageType: "CHALLENGE",
        content: `[${candidate.severity}] ${candidate.description}`,
        evidenceIds: candidate.evidenceRefs,
        referencedReportIds: [`${params.investigationId}:${candidate.targetAgent}:v1`],
        requestedAction: candidate.requestedAction,
        priority: candidate.severity === "CRITICAL" ? "CRITICAL" : candidate.severity === "HIGH" ? "HIGH" : "MEDIUM",
        createdAt: params.nowIso,
      }));
    }
  };

  if (state.observations?.market?.volume24hUsd === undefined && state.marketReport) {
    registerChallenge({
      challengeId: `rt-market-volume-${params.investigationId.slice(0, 8)}`,
      affectedReports: ["market"],
      severity: "MEDIUM",
      description: "Market report lacks 24h volume confirmation; price trend signals may reflect thin liquidity.",
      evidenceRefs: evidenceIds.filter(id => id.startsWith("ev-market-")),
      requestedAction: "Re-evaluate market confidence and note volume absence explicitly.",
      targetAgent: "market",
    });
  }

  if (
    state.observations?.liquidity?.quotePriceImpactBps === undefined &&
    state.observations?.quote?.quote.priceImpactBps == null &&
    state.liquidityReport
  ) {
    registerChallenge({
      challengeId: `rt-liquidity-impact-${params.investigationId.slice(0, 8)}`,
      affectedReports: ["liquidity"],
      severity: "HIGH",
      description: "Liquidity report lacks trade-specific quote price impact and complete execution cost breakdown.",
      evidenceRefs: evidenceIds.filter(id => id.startsWith("ev-liquidity-") || id.startsWith("ev-quote-")),
      requestedAction: "Re-check executable quote impact and fee completeness before approval.",
      targetAgent: "liquidity",
    });
  }

  if (state.observations?.hts && state.securityReport) {
    registerChallenge({
      challengeId: `rt-security-hts-${params.investigationId.slice(0, 8)}`,
      affectedReports: ["security"],
      severity: state.observations.hts.deleted || state.observations.hts.paused ? "CRITICAL" : "HIGH",
      description: "HTS token key ownership, authority isolation, and reserve backing require explicit verification.",
      evidenceRefs: evidenceIds.filter(id => id.startsWith("ev-hts-")),
      requestedAction: "Re-verify HTS control flags and enforce fail-closed security posture.",
      targetAgent: "security",
    });
  } else if (state.observations?.security?.sourceCode === undefined && state.securityReport) {
    registerChallenge({
      challengeId: `rt-security-source-${params.investigationId.slice(0, 8)}`,
      affectedReports: ["security"],
      severity: "HIGH",
      description: "Contract source screening is unavailable; security safety cannot be assumed.",
      evidenceRefs: evidenceIds.filter(id => id.startsWith("ev-security-")),
      requestedAction: "Confirm unverified/unscreened status and withhold APPROVE recommendation.",
      targetAgent: "security",
    });
  }

  for (const previous of params.existingChallenges ?? []) {
    if (!challenges.some(challenge => challenge.challengeId === previous.challengeId)) {
      challenges.push({ ...previous, resolutionStatus: "ADDRESSED", resolutionNote: "Required evidence is present in the refreshed provider observations." });
    }
  }
  return { challenges, messages };
}

export function createChallengeAcknowledgementId(): string {
  return randomUUID();
}
