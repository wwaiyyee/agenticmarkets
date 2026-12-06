import { z } from "zod";
import type { UsageMetrics } from "../providers/model";

const RawUintString = z.string().regex(/^(0|[1-9]\d{0,59})$/);

export const EconomicInputSchema = z.object({
  valuationCurrency: z.string().min(1).default("USD_MICROS"),
  baselineExpectedOutRaw: RawUintString.optional(),
  recommendedExpectedOutRaw: RawUintString.optional(),
  baselineExecutionCostMicros: RawUintString.optional(),
  recommendedExecutionCostMicros: RawUintString.optional(),
  aiServiceFeeMicros: RawUintString.optional(),
  /** Conversion factor from raw token output to valuationCurrency (numerator/denominator). */
  outputToValuationNumerator: RawUintString.optional(),
  outputToValuationDenominator: RawUintString.optional(),
  worstCaseDownsideMicros: RawUintString.optional(),
  usageMetrics: z.custom<UsageMetrics>().optional(),
}).strict();

export type EconomicInput = z.infer<typeof EconomicInputSchema>;

export const EconomicAnalysisSchema = z.object({
  status: z.enum(["COMPLETE", "INCOMPLETE"]),
  valuationCurrency: z.string().min(1),
  baselineExpectedOutputRaw: z.string().optional(),
  recommendedExpectedOutputRaw: z.string().optional(),
  baselineExecutionCostMicros: z.string().optional(),
  recommendedExecutionCostMicros: z.string().optional(),
  expectedExecutionSavingsMicros: z.string().optional(),
  aiServiceFeeMicros: z.string().optional(),
  estimatedAiOperationalCostMicros: z.string().optional(),
  netUserBenefitMicros: z.string().optional(),
  agentServiceRevenueMicros: z.string().optional(),
  agentNetProfitMicros: z.string().optional(),
  breakEvenServiceFeeMicros: z.string().optional(),
  downsideExposureMicros: z.string().optional(),
  positiveUserBenefit: z.boolean(),
  missingCosts: z.array(z.string()),
  assumptions: z.array(z.string()),
}).strict();

export type EconomicAnalysis = z.infer<typeof EconomicAnalysisSchema>;

/**
 * Deterministic decimal-safe economic & agent profitability engine.
 * Never assumes missing costs are zero. Separates projected economics from realized economics.
 */
export function evaluateEconomicBenefit(rawInput: EconomicInput): EconomicAnalysis {
  const input = EconomicInputSchema.parse(rawInput);
  const missingCosts: string[] = [];

  if (!input.baselineExpectedOutRaw) missingCosts.push("Baseline expected token output unavailable");
  if (!input.recommendedExpectedOutRaw) missingCosts.push("Recommended expected token output unavailable");
  if (!input.baselineExecutionCostMicros) missingCosts.push("Baseline execution cost unavailable");
  if (!input.recommendedExecutionCostMicros) missingCosts.push("Recommended execution cost unavailable");
  if (!input.aiServiceFeeMicros) missingCosts.push("AI service fee unavailable");

  // Compute operational cost from actual UsageMetrics if LLM was used; if LLM was not used, cost is 0 only if explicitly unconfigured.
  let operationalCostMicros: string | undefined;
  if (input.usageMetrics) {
    if (input.usageMetrics.llmConfigured) {
      operationalCostMicros = BigInt(Math.round(input.usageMetrics.estimatedCostUsd * 1_000_000)).toString();
    } else {
      operationalCostMicros = "0";
    }
  } else {
    missingCosts.push("AI operational cost metrics unavailable");
  }

  const canComputeBenefit =
    input.baselineExpectedOutRaw !== undefined &&
    input.recommendedExpectedOutRaw !== undefined &&
    input.baselineExecutionCostMicros !== undefined &&
    input.recommendedExecutionCostMicros !== undefined &&
    input.aiServiceFeeMicros !== undefined &&
    input.outputToValuationNumerator !== undefined &&
    input.outputToValuationDenominator !== undefined &&
    BigInt(input.outputToValuationDenominator) > 0n;

  if (!canComputeBenefit) {
    if (input.outputToValuationNumerator === undefined || input.outputToValuationDenominator === undefined) {
      missingCosts.push("Valuation conversion rate unavailable");
    }
    return EconomicAnalysisSchema.parse({
      status: "INCOMPLETE",
      valuationCurrency: input.valuationCurrency,
      ...(input.baselineExpectedOutRaw ? { baselineExpectedOutputRaw: input.baselineExpectedOutRaw } : {}),
      ...(input.recommendedExpectedOutRaw ? { recommendedExpectedOutputRaw: input.recommendedExpectedOutRaw } : {}),
      ...(input.baselineExecutionCostMicros ? { baselineExecutionCostMicros: input.baselineExecutionCostMicros } : {}),
      ...(input.recommendedExecutionCostMicros ? { recommendedExecutionCostMicros: input.recommendedExecutionCostMicros } : {}),
      ...(input.aiServiceFeeMicros ? { aiServiceFeeMicros: input.aiServiceFeeMicros } : {}),
      ...(operationalCostMicros !== undefined ? { estimatedAiOperationalCostMicros: operationalCostMicros } : {}),
      ...(input.worstCaseDownsideMicros ? { downsideExposureMicros: input.worstCaseDownsideMicros } : {}),
      positiveUserBenefit: false,
      missingCosts,
      assumptions: ["Projected economics only; missing costs remain explicitly unknown and are never treated as zero."],
    });
  }

  const num = BigInt(input.outputToValuationNumerator!);
  const den = BigInt(input.outputToValuationDenominator!);
  const outDiff = BigInt(input.recommendedExpectedOutRaw!) - BigInt(input.baselineExpectedOutRaw!);
  const outSavingsMicros = (outDiff * num) / den;
  const costSavingsMicros = BigInt(input.baselineExecutionCostMicros!) - BigInt(input.recommendedExecutionCostMicros!);
  const expectedExecutionSavings = outSavingsMicros + costSavingsMicros;
  const serviceFee = BigInt(input.aiServiceFeeMicros!);
  const netUserBenefit = expectedExecutionSavings - serviceFee;

  const opCost = operationalCostMicros !== undefined ? BigInt(operationalCostMicros) : undefined;
  const agentNetProfit = opCost !== undefined ? serviceFee - opCost : undefined;

  return EconomicAnalysisSchema.parse({
    status: missingCosts.length === 0 ? "COMPLETE" : "INCOMPLETE",
    valuationCurrency: input.valuationCurrency,
    baselineExpectedOutputRaw: input.baselineExpectedOutRaw,
    recommendedExpectedOutputRaw: input.recommendedExpectedOutRaw,
    baselineExecutionCostMicros: input.baselineExecutionCostMicros,
    recommendedExecutionCostMicros: input.recommendedExecutionCostMicros,
    expectedExecutionSavingsMicros: expectedExecutionSavings.toString(),
    aiServiceFeeMicros: serviceFee.toString(),
    ...(opCost !== undefined ? { estimatedAiOperationalCostMicros: opCost.toString() } : {}),
    netUserBenefitMicros: netUserBenefit.toString(),
    agentServiceRevenueMicros: serviceFee.toString(),
    ...(agentNetProfit !== undefined ? { agentNetProfitMicros: agentNetProfit.toString() } : {}),
    breakEvenServiceFeeMicros: expectedExecutionSavings.toString(),
    ...(input.worstCaseDownsideMicros ? { downsideExposureMicros: input.worstCaseDownsideMicros } : {}),
    positiveUserBenefit: netUserBenefit > 0n && missingCosts.length === 0,
    missingCosts,
    assumptions: [
      "Projected economics only (not realized swap profit).",
      "AI service fee and execution costs are deducted before reporting net user benefit.",
    ],
  });
}
