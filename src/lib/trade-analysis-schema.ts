import { InvestigationTelemetrySchema } from "./investigation-telemetry";
import { z } from "zod";
import { AnalysisResultSchema } from "./analysis-result-schema";
import { AgentIdentitySchema, NetworkSchema, SwapQuoteSchema, TradeRequestSchema } from "@/shared/schemas";
import { InvestigationProgressSchema } from "./investigation-progress";
import { ContinuationSchema, UserReviewSchema } from "./investigation-review-schema";

// Native-input, read-only request. Ownership, IDs, quotes and authorization are server-owned.
export const TradeAnalysisInputSchema = z.object({
  network: NetworkSchema,
  tokenOut: z.string().min(1).max(80),
  tokenSymbol: z.string().trim().min(1).max(32),
  amountIn: z.string().regex(/^[1-9]\d{0,77}$/),
  slippageBps: z.number().int().min(1).max(5000),
}).strict().superRefine((input, ctx) => {
  const valid = input.network === "hedera-testnet" ? /^(0\.0\.[1-9]\d*|0x[0-9a-fA-F]{40})$/.test(input.tokenOut)
    : /^0x[0-9a-fA-F]{40}$/.test(input.tokenOut) && !/^0x0{40}$/i.test(input.tokenOut);
  if (!valid) ctx.addIssue({ code: "custom", path: ["tokenOut"], message: "Destination identifier does not match the selected testnet" });
  if (/^[1-9]\d{0,77}$/.test(input.amountIn) && BigInt(input.amountIn) >= (1n << 256n)) ctx.addIssue({ code: "custom", path: ["amountIn"], message: "Amount exceeds token encoding limits" });
});
export type TradeAnalysisInput = z.infer<typeof TradeAnalysisInputSchema>;

export const TradeQuoteResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("AVAILABLE"), quote: SwapQuoteSchema }),
  z.object({ status: z.literal("UNAVAILABLE"), code: z.enum(["UNSUPPORTED", "UNAVAILABLE", "NO_LIQUIDITY", "INCONSISTENT", "INVALID_QUOTE"]), reason: z.string() }),
]);
export const TradeAnalysisMetaSchema = z.object({
  investigationId: z.string().regex(/^[a-f0-9]{64}$/), request: TradeRequestSchema,
  roster: z.array(AgentIdentitySchema),
  quoteResult: TradeQuoteResultSchema,
  // NOT_APPLICABLE: no AURA service fee is charged, so there is no fee for the route to beat (WEB-07 payments are off).
  economicDecision: z.enum(["PASS", "FAIL", "UNAVAILABLE", "NOT_APPLICABLE"]), economicReasons: z.array(z.string()), executionAuthorized: z.literal(false),
});
export const StoredTradeResultSchema = z.object({ analysis: AnalysisResultSchema, trade: TradeAnalysisMetaSchema, telemetry: InvestigationTelemetrySchema.optional() });
/** Network fees AURA paid for this run's verified HCS records (forecast and decision). */
// feeRevenueTinybars: AURA fees the user paid for this run, from verified on-chain payments.
export const RunCostsSchema = z.object({ hcsMessages: z.number().int().nonnegative(), hcsFeeTinybars: z.string().regex(/^\d+$/), feeRevenueTinybars: z.string().regex(/^\d+$/).optional() });
export type RunCosts = z.infer<typeof RunCostsSchema>;
export const TradeAnalysisStatusSchema = z.object({
  investigationId: z.string().regex(/^[a-f0-9]{64}$/), status: z.enum(["RUNNING", "COMPLETED", "ERROR"]),
  result: StoredTradeResultSchema.optional(), error: z.string().optional(),
  progress: InvestigationProgressSchema.optional(),
  telemetry: InvestigationTelemetrySchema.optional(),
  resultDigest: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  review: UserReviewSchema.optional(),
  continuation: ContinuationSchema.optional(),
  runCosts: RunCostsSchema.optional(),
});
export type StoredTradeResult = z.infer<typeof StoredTradeResultSchema>;
export type TradeAnalysisMeta = z.infer<typeof TradeAnalysisMetaSchema>;
