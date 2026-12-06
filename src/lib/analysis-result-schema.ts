import { z } from "zod";
import { SignedReportSchema } from "@/shared/schemas";

export const ProposalResultSchema = z.object({
  comparisonId: z.string(), checkedAt: z.string(), scope: z.string(), diagnostics: z.array(z.string()), sourceLinks: z.array(z.string()),
  token: z.object({ tokenId: z.string(), symbol: z.string(), name: z.string(), decimals: z.number() }).nullable(),
  pools: z.array(z.object({ contractId: z.string(), hbarReserveTinybar: z.string().regex(/^\d+$/), usdcReserveRaw: z.string().regex(/^\d+$/), inputExceedsHbarReserve: z.boolean() })),
  economicAssessment: z.object({ decision: z.enum(["PASS", "FAIL"]), executionEligible: z.literal(false),
    proposal: z.object({ amountInTinybar: z.string().regex(/^\d+$/), serviceFeeTinybar: z.string().regex(/^\d+$/), tokenOut: z.string() }),
    checks: z.array(z.object({ id: z.string(), status: z.enum(["PASS", "FAIL"]), reason: z.string(), failureKind: z.string().optional() })),
  }),
});

export const LiquidityIdentitySchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("VERIFIED"), signedReport: SignedReportSchema }),
  z.object({ status: z.literal("FAILED"), reason: z.string() }),
]);


const Report = z.object({ status: z.enum(["AVAILABLE", "PARTIAL", "UNAVAILABLE"]), recommendation: z.string(), riskScore: z.number().finite().min(0).max(100).optional(), reasoning: z.string(),
  method: z.string().optional(), role: z.string().optional(), timestamp: z.string().optional(), confidence: z.number().min(0).max(100).optional(),
  evidence: z.array(z.object({ value: z.union([z.string(), z.number()]), source: z.string(), observedAt: z.string(), blockRef: z.string().optional(), payloadDigest: z.string().optional() })) });
/** LLM usage measured during the run (token counts from the provider; cost estimated at the model's list price). */
export const UsageMetricsResultSchema = z.object({
  model: z.string(), llmCalls: z.number().int().nonnegative(), promptTokens: z.number().int().nonnegative(),
  completionTokens: z.number().int().nonnegative(), totalTokens: z.number().int().nonnegative(), estimatedCostUsd: z.number().finite().nonnegative(),
});
export const AnalysisResultSchema = z.object({
  usageMetrics: UsageMetricsResultSchema.optional(),
  reportIdentities: z.partialRecord(z.enum(["market", "security", "liquidity", "redteam", "simulation", "decision"]), LiquidityIdentitySchema).optional(),
  liquidityIdentity: LiquidityIdentitySchema.optional(),
  proposal: ProposalResultSchema.optional(),
  instrument: z.object({ name: z.string(), tokenId: z.string(), network: z.string(), note: z.string() }).optional(),
  providerFacts: z.unknown().optional(), currentPrice: z.number().finite().optional(), poolLiquidity: z.number().finite().optional(), volume24h: z.number().finite().optional(),
  chartHistory: z.array(z.object({ timestamp: z.number(), price: z.number().finite().positive() })).optional(),
  completedStages: z.array(z.string()), errors: z.array(z.string()),
  marketReport: Report, securityReport: Report, liquidityReport: Report, redteamReport: Report, simulationReport: Report, decisionReport: Report,
  policy: z.object({ decision: z.string(), executionEligible: z.literal(false), executionBlockers: z.array(z.string()), reasons: z.array(z.string()).optional(),
    policyVersion: z.string().optional(), timestamp: z.string().optional(), analysisRecommendation: z.string().optional(), score: z.number().finite().optional() }),
  stressResults: z.object({ total: z.number(), passed: z.number(), failed: z.number(), unavailable: z.number(), validation: z.object({ passed: z.number(), failed: z.number(), missingEvidence: z.number(), scenarioBreaches: z.number(), decisionReady: z.boolean() }).optional(), results: z.array(z.object({ validationStatus: z.enum(["PASS", "FAIL"]).optional(), failureKind: z.enum(["MISSING_EVIDENCE", "SCENARIO_LIMIT"]).optional(), id: z.string(), question: z.string(), category: z.string().optional(), status: z.string(), reason: z.string(), metrics: z.record(z.string(), z.string()).optional() })) }).optional(),
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;
