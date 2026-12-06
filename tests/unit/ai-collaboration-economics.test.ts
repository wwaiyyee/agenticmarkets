import { describe, expect, it } from "vitest";
import { runCollaborationRound } from "@/modules/ai/graph/collaboration";
import { unavailable } from "@/modules/ai/agents/report";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { createAgentMessage, validateMessageRoute } from "@/modules/ai/communication/messages";
import { EvidenceRegistry } from "@/modules/ai/evidence-registry";
import { evaluateEconomicBenefit } from "@/modules/ai/economics/profitability";
import { buildFinalInvestigationReport } from "@/modules/ai/reports/final-report";
import { createInitialUsageMetrics, OpenAIModelProvider } from "@/modules/ai/providers/model";
import { loadAIConfig } from "@/modules/ai/config";

const now = Date.parse("2026-12-06T01:00:00Z");
const timestamp = new Date(now).toISOString();
const origin = {
  chainId: 296 as const,
  tokenAddress: "0.0.123",
  source: "test fixture",
  observedAt: timestamp,
  blockRef: "test-block",
  payloadDigest: "a".repeat(64),
};

describe("collaborative multi-agent graph, economics, and reporting", () => {
  it("routes missing evidence to review when retries are disabled", async () => {
    const result = await runInvestigation("TEST", "0.0.123", 296, { now: () => now, enableReinvestigation: false });
    expect(result.reinvestigationRound).toBe(0);
    expect(result.completedStages).toContain("human_review");
    // Simulation and decision still run, but an open challenge keeps policy at REVIEW and blocks APPROVE.
    expect(result.completedStages).toContain("simulation");
    expect(result.policy.analysisRecommendation).not.toBe("LOW_RISK");
    expect(result.policy.reasons.join(" ")).toContain("Unresolved red-team challenge");
    expect(result.decisionReport?.recommendation).not.toBe("APPROVE");
    expect(result.policy.executionEligible).toBe(false);
  });

  it("rejects unbounded or malformed retry limits", async () => {
    for (const maxReinvestigationRounds of [-1, 3, NaN, 0.5]) {
      await expect(runInvestigation("TEST", "0.0.123", 296, {
        maxReinvestigationRounds, now: () => now,
      })).rejects.toThrow("Invalid reinvestigation limit");
    }
  });

  it("enforces allowlisted agent message routes", () => {
    expect(validateMessageRoute("market", "liquidity")).toBe(true);
    expect(validateMessageRoute("redteam", "security")).toBe(true);
    expect(validateMessageRoute("decision", "market")).toBe(false);
    expect(validateMessageRoute("market", "market")).toBe(false);
    expect(() =>
      createAgentMessage({
        investigationId: "inv-1",
        fromAgent: "decision",
        toAgent: "liquidity",
        messageType: "REQUEST",
        content: "Not allowed",
        createdAt: timestamp,
      }),
    ).toThrow("Disallowed agent message route");
  });

  it("keeps missing risk unknown in cross-agent messages", async () => {
    const state = { tokenSymbol: "TEST", tokenAddress: "0.0.123", chainId: 296, analysisAt: timestamp, errors: [] };
    const result = await runCollaborationRound({ ...state, marketReport: unavailable("market", "Missing observations", state) }, { investigationId: "test-missing-risk", nowIso: timestamp });
    expect(result.messages[0].content).toContain("risk is unavailable");
    expect(result.messages[0].content).not.toContain("50/100");
  });

  it("validates evidence registry references and hashes data", () => {
    const registry = new EvidenceRegistry();
    registry.register({
      evidenceId: "ev-1",
      source: "mirror",
      sourceType: "VERIFIED_BLOCKCHAIN_DATA",
      network: "hedera-testnet",
      tokenAddresses: ["0.0.123"],
      retrievedAt: timestamp,
      observedAt: timestamp,
      relevantData: { tvlUsd: 50000 },
      units: "USD",
      freshnessStatus: "FRESH",
      verificationStatus: "VERIFIED",
    });
    expect(registry.validateReferences(["ev-1"])).toEqual({ valid: true, missingIds: [] });
    expect(registry.validateReferences(["ev-1", "ev-missing"])).toEqual({
      valid: false,
      missingIds: ["ev-missing"],
    });
  });

  it("triggers bounded targeted reinvestigation and preserves report versions", async () => {
    const events: string[] = [];
    const partialObservations = {
      market: {
        ...origin,
        priceUsd: 1,
        history: Array.from({ length: 60 }, (_, i) => ({
          timestamp: now - (59 - i) * 60_000,
          price: 1 + i / 100,
        })),
        // volume24hUsd intentionally omitted to trigger Red-Team challenge
      },
      security: {
        ...origin,
        verified: true,
        // sourceCode intentionally omitted to trigger Red-Team challenge
        warnings: [],
      },
      liquidity: {
        ...origin,
        tvlUsd: 500_000,
        volume24hUsd: 25_000,
        // quotePriceImpactBps omitted to trigger Red-Team challenge
      },
    };

    const result = await runInvestigation("TEST", "0.0.123", 296, {
      investigationId: "inv-reinvest-1",
      now: () => now,
      loadObservations: async () => partialObservations,
      maxReinvestigationRounds: 2,
      onEvent: ev => {
        events.push(ev.type);
      },
    });

    expect(result.reinvestigationRound).toBe(1);
    expect((result.redTeamChallenges ?? []).length).toBeGreaterThanOrEqual(2);
    expect((result.agentMessages ?? []).some(m => m.messageType === "CHALLENGE")).toBe(true);
    expect((result.agentMessages ?? []).some(m => m.messageType === "REVISION")).toBe(true);

    // Original v1 reports are preserved alongside v2 revisions
    const marketVersions = (result.reportVersions ?? []).filter(v => v.agentRole === "market");
    expect(marketVersions.map(v => v.version)).toEqual([1, 2]);
    expect(events).toContain("CHALLENGE_CREATED");
    expect(events).toContain("REINVESTIGATION_STARTED");
    expect(events).toContain("REPORT_REVISED");
    expect(events).toContain("HUMAN_REVIEW_REQUIRED");
    expect(result.completedStages).toContain("human_review");
    expect(result.completedStages).toContain("simulation");
    expect(result.decisionReport?.recommendation).not.toBe("APPROVE");
    expect(["REVIEW", "REJECT"]).toContain(result.policy.decision);
    expect(marketVersions[0].evidenceIds.length).toBeGreaterThan(0);
  });

  it("computes deterministic economics and keeps missing costs explicitly incomplete", () => {
    const incomplete = evaluateEconomicBenefit({
      valuationCurrency: "USD_MICROS",
      baselineExpectedOutRaw: "1000000",
      recommendedExpectedOutRaw: "1200000",
    });
    expect(incomplete.status).toBe("INCOMPLETE");
    expect(incomplete.positiveUserBenefit).toBe(false);
    expect(incomplete.missingCosts.length).toBeGreaterThan(0);

    const completePositive = evaluateEconomicBenefit({
      valuationCurrency: "USD_MICROS",
      baselineExpectedOutRaw: "10000000",
      recommendedExpectedOutRaw: "12000000",
      baselineExecutionCostMicros: "500000",
      recommendedExecutionCostMicros: "400000",
      aiServiceFeeMicros: "300000",
      outputToValuationNumerator: "1",
      outputToValuationDenominator: "1",
      usageMetrics: createInitialUsageMetrics(loadAIConfig({})),
    });
    expect(completePositive.status).toBe("COMPLETE");
    // Out savings = 2,000,000; cost savings = 100,000; total = 2,100,000; net = 2,100,000 - 300,000 = 1,800,000
    expect(completePositive.netUserBenefitMicros).toBe("1800000");
    expect(completePositive.positiveUserBenefit).toBe(true);

    const negativeNet = evaluateEconomicBenefit({
      valuationCurrency: "USD_MICROS",
      baselineExpectedOutRaw: "10000000",
      recommendedExpectedOutRaw: "10100000",
      baselineExecutionCostMicros: "500000",
      recommendedExecutionCostMicros: "500000",
      aiServiceFeeMicros: "300000",
      outputToValuationNumerator: "1",
      outputToValuationDenominator: "1",
      usageMetrics: createInitialUsageMetrics(loadAIConfig({})),
    });
    expect(negativeNet.netUserBenefitMicros).toBe("-200000");
    expect(negativeNet.positiveUserBenefit).toBe(false);
  });

  it("builds a versioned FinalInvestigationReport whose hash changes on modification", async () => {
    const result = await runInvestigation("TEST", "0.0.123", 296, {
      investigationId: "inv-final-1",
      now: () => now,
      loadObservations: async () => ({
        market: {
          ...origin,
          priceUsd: 1,
          history: Array.from({ length: 60 }, (_, i) => ({
            timestamp: now - (59 - i) * 60_000,
            price: 1 + i / 100,
          })),
          volume24hUsd: 1000,
        },
        security: { ...origin, verified: true, sourceCode: "contract Test {}", warnings: [] },
        liquidity: { ...origin, tvlUsd: 1_000_000, volume24hUsd: 1000, quotePriceImpactBps: 10 },
      }),
    });

    const report1 = buildFinalInvestigationReport({ investigationId: "inv-final-1", result });
    expect(report1.reportHash).toMatch(/^[a-f0-9]{64}$/);
    expect(report1.markdownSummary).toContain("AURA Investigation Report");

    const report2 = buildFinalInvestigationReport({
      investigationId: "inv-final-1",
      result: { ...result, tokenSymbol: "MODIFIED" },
    });
    expect(report2.reportHash).not.toBe(report1.reportHash);
  });

  it("fails closed on OpenAIModelProvider when OPENAI_API_KEY is absent", async () => {
    const cfg = loadAIConfig({});
    const provider = new OpenAIModelProvider(cfg);
    expect(provider.isConfigured).toBe(false);
    const usage = createInitialUsageMetrics(cfg);
    const res = await provider.invokeStructured(
      {
        systemPrompt: "test",
        userPrompt: "test",
        schema: (await import("zod")).z.object({ ok: (await import("zod")).z.boolean() }),
        schemaName: "test",
      },
      usage,
    );
    expect(res.ok).toBe(false);
    expect(usage.llmCalls).toBe(0);
  });
});
