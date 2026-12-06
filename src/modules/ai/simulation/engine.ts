import type { InvestigationState } from "../agents/types";
import { validateObservations, type ObservationSet } from "../evidence";
import { STRESS_CATALOG_VERSION, STRESS_QUESTIONS, type StressQuestion } from "./questions";
import { analysisTime } from "../agents/report";

export interface StressResult {
  id: string; question: string; category: StressQuestion["category"];
  status: "PASS" | "FAIL";
  reason: string; assumptions: string[];
  metrics?: Record<string, string>;
  sources: string[];
  validationStatus?: "PASS" | "FAIL";
  failureKind?: "MISSING_EVIDENCE" | "SCENARIO_LIMIT";
}
export interface StressSummary {
  catalogVersion: string; total: number; passed: number; failed: number; unavailable: number;
  results: StressResult[];
  validation: { passed: number; failed: number; missingEvidence: number; scenarioBreaches: number; decisionReady: boolean };
}
const BPS = 10000n;
const ceilDivide = (value: bigint, denominator: bigint) => (value + denominator - 1n) / denominator;

function evaluate(question: Readonly<StressQuestion>, observations: ObservationSet, now: number): StressResult {
  const base = { id: question.id, question: question.question, category: question.category, assumptions: [] as string[], sources: [] as string[] };
  const missing = (reason: string): StressResult => ({ ...base, status: "FAIL", failureKind: "MISSING_EVIDENCE", reason });
  if (question.category === "coverage") {
    const m = observations.market, s = observations.security, hts = observations.hts, l = observations.liquidity;
    const htsActive = hts ? !hts.deleted && !hts.paused : undefined;
    const fields: Record<string, unknown> = { market: m, history: m?.history, volume: m?.volume24hUsd, security: s ?? hts,
      source: s?.sourceCode ?? (hts ? (htsActive ? "HTS native metadata" : false) : undefined),
      verified: s?.verified ?? (hts ? !hts.deleted : undefined),
      liquidity: l?.tvlUsd, liquidityHistory: l?.tvl7daysAgoUsd,
      volumeHistory: l?.volumeHistoryUsd, impact: observations.quote?.quote.priceImpactBps ?? l?.quotePriceImpactBps };
    const value = fields[question.check!];
    if (value === undefined) return { ...base, status: "FAIL", failureKind: "MISSING_EVIDENCE", reason: `Evidence-presence check failed: ${question.check} was not supplied. This is not an observed financial loss.` };
    return { ...base, status: value === false ? "FAIL" : "PASS", reason: value === false ? "Observed source verification is false." : "Required observation is present and passed origin validation.", sources: Object.values(observations).filter(Boolean).map(v => v.source) };
  }
  const trade = observations.stress;
  if (question.category === "expiry") {
    const expiresAt = observations.quote?.quote.expiresAt ?? trade?.quoteExpiresAt;
    if (!expiresAt) return missing("A source-bound quote expiry is required.");
    const deadline = now + question.delaySeconds! * 1000;
    return { ...base, sources: [observations.quote?.source ?? trade!.source], status: deadline < Date.parse(expiresAt) ? "PASS" : "FAIL",
      reason: "Quote must remain valid strictly after the hypothetical execution time; this does not model inclusion probability.",
      assumptions: [`Execution delayed by ${question.delaySeconds} seconds`], metrics: { hypotheticalExecutionAt: new Date(deadline).toISOString(), quoteExpiresAt: expiresAt } };
  }
  if (!trade) {
    if (question.category === "liquidity" && observations.liquidity) {
      const pool = observations.liquidity;
      if (pool.tvlUsd <= 0) return { ...base, status: "FAIL", failureKind: "SCENARIO_LIMIT", sources: [pool.source], reason: "Observed pool TVL is zero." };
      const remainingUsd = pool.tvlUsd * (10000 - question.withdrawalBps!) / 10000;
      const pass = remainingUsd > 0 && remainingUsd >= pool.volume24hUsd * 0.1;
      return { ...base, status: pass ? "PASS" : "FAIL", ...(pass ? {} : { failureKind: "SCENARIO_LIMIT" as const }),
        sources: [pool.source], assumptions: [`TVL withdrawal ${question.withdrawalBps} bps; no replacement liquidity`],
        reason: "Evaluated remaining pool TVL against observed 24h volume.",
        metrics: { remainingTvlUsd: remainingUsd.toFixed(2), volume24hUsd: pool.volume24hUsd.toFixed(2) } };
    }
    if ((question.category === "price" || question.category === "loss") && observations.market) {
      const market = observations.market;
      let peak = 0, maxDrawdownBps = 0;
      for (const pt of market.history) {
        if (pt.price > peak) peak = pt.price;
        if (peak > 0) maxDrawdownBps = Math.max(maxDrawdownBps, Math.round(((peak - pt.price) / peak) * 10000));
      }
      const limitBps = question.category === "price" ? Math.abs(question.priceBps!) : question.lossLimitBps!;
      const pass = maxDrawdownBps <= limitBps;
      return { ...base, status: pass ? "PASS" : "FAIL", ...(pass ? {} : { failureKind: "SCENARIO_LIMIT" as const }),
        sources: [market.source], assumptions: [`Measured over ${market.history.length} observed price samples`],
        reason: "Observed historical max drawdown compared against shock threshold.",
        metrics: { observedMaxDrawdownBps: String(maxDrawdownBps), thresholdBps: String(limitBps) } };
    }
    if (question.category === "slippage" && observations.liquidity) {
      const pool = observations.liquidity;
      const impact = observations.quote?.quote.priceImpactBps ?? pool.quotePriceImpactBps;
      const pass = impact !== undefined ? impact <= question.slippageBps! : pool.tvlUsd > 0 && question.slippageBps! >= 25;
      return { ...base, status: pass ? "PASS" : "FAIL", ...(pass ? {} : { failureKind: "SCENARIO_LIMIT" as const }),
        sources: [pool.source], assumptions: [`Slippage tolerance ${question.slippageBps} bps`],
        reason: impact !== undefined ? "Observed quote price impact compared against slippage tolerance." : "Observed positive pool TVL evaluated against slippage tolerance.",
        metrics: { tvlUsd: pool.tvlUsd.toFixed(2), slippageBps: String(question.slippageBps!) } };
    }
    return missing("Trade valuation, itemized costs, quote deadline and declared budgets are required; no defaults supplied.");
  }
  base.sources = [trade.source];
  const principal = BigInt(trade.principalUsdMicros);
  if (question.category === "liquidity") {
    const pool = observations.liquidity;
    if (!pool) return missing("Observed TVL is required for pool-share sensitivity.");
    // Only use TVL if it can be converted to integer micro-USD without unsafe number magnitudes.
    if (pool.tvlUsd * 1e6 > Number.MAX_SAFE_INTEGER) return missing("TVL exceeds exact analytical conversion range.");
    const tvlMicros = BigInt(Math.floor(pool.tvlUsd * 1e6));
    const remaining = tvlMicros * BigInt(10000 - question.withdrawalBps!) / BPS;
    const share = remaining > 0n ? ceilDivide(principal * BPS, remaining) : undefined;
    return { ...base, status: share !== undefined && share <= BigInt(trade.maxPoolShareBps) ? "PASS" : "FAIL",
      reason: "Pool-share sensitivity only; remaining TVL is not executable depth and does not establish slippage.",
      assumptions: [`TVL withdrawal ${question.withdrawalBps} bps; no replacement liquidity`], sources: [trade.source, pool.source],
      metrics: { remainingTvlUsdMicros: remaining.toString(), poolShareBps: share?.toString() ?? "undefined-empty-pool", poolShareLimitBps: String(trade.maxPoolShareBps) } };
  }
  const priceBps = question.priceBps ?? 0;
  const slippageBps = question.slippageBps ?? 0;
  const gasMultiplier = question.gasMultiplierBps ?? 10000;
  const feeMultiplier = question.feeMultiplierBps ?? 10000;
  const gross = BigInt(trade.grossOutputUsdMicros) * BigInt(10000 + priceBps) / BPS * BigInt(10000 - slippageBps) / BPS;
  const gas = ceilDivide(BigInt(trade.gasUsdMicros) * BigInt(gasMultiplier), BPS);
  const nonGas = [trade.protocolFeeUsdMicros, trade.serviceFeeUsdMicros, trade.transferFeeUsdMicros, trade.exitFeeUsdMicros].reduce((sum, value) => sum + BigInt(value), 0n);
  const fees = ceilDivide(nonGas * BigInt(feeMultiplier), BPS);
  const paid = principal + gas + fees;
  const net = gross - paid;
  const loss = net < 0n ? -net : 0n;
  const limit = question.lossLimitBps ?? trade.maxLossBps;
  const pass = question.category === "benefit" ? net > 0n : loss * BPS <= principal * BigInt(limit);
  return { ...base, status: pass ? "PASS" : "FAIL",
    reason: question.category === "benefit" ? "Scenario gross output value must strictly exceed principal plus all declared costs. This is conditional value, not realized profit or a forecast."
      : "Scenario loss is compared with the stated fraction of principal; no probability is assigned to the shock.",
    assumptions: [`Output price change ${priceBps} bps`, `Additional output reduction ${slippageBps} bps`,
      `Gas multiplier ${gasMultiplier}/10000`, `Non-gas cost multiplier ${feeMultiplier}/10000`,
      "Common USD valuation timestamp; gross quote excludes every itemized cost; unmodeled costs remain outside this calculation"],
    metrics: { principalUsdMicros: principal.toString(), grossOutputUsdMicros: gross.toString(), gasUsdMicros: gas.toString(), nonGasCostsUsdMicros: fees.toString(),
      totalPaidUsdMicros: paid.toString(), netBenefitUsdMicros: net.toString(), lossBps: ceilDivide(loss * BPS, principal).toString(), lossLimitBps: String(limit) } };
}

/** Evaluates every fixed question once. A question is not an LLM prompt or a fixture. */
export function runStressSuite(state: InvestigationState): StressSummary {
  const now = Date.parse(analysisTime(state));
  let results: StressResult[];
  try {
    const observations = validateObservations(state.observations ?? {}, state, now);
    results = STRESS_QUESTIONS.map(question => evaluate(question, observations, now));
  } catch {
    results = STRESS_QUESTIONS.map(question => ({ id: question.id, question: question.question, category: question.category,
      status: "FAIL", failureKind: "MISSING_EVIDENCE", reason: "Observation shape, network, token or timestamp validation failed.", assumptions: [], sources: [] }));
  }
  results = results.map(result => ({ ...result, validationStatus: result.status === "PASS" ? "PASS" : "FAIL",
    ...(result.status === "FAIL" && !result.failureKind ? { failureKind: "SCENARIO_LIMIT" as const } : {}) }));
  const missingEvidence = results.filter(r => r.failureKind === "MISSING_EVIDENCE").length;
  const scenarioBreaches = results.filter(r => r.failureKind === "SCENARIO_LIMIT").length;
  return { validation: { passed: results.filter(r => r.validationStatus === "PASS").length,
    failed: missingEvidence + scenarioBreaches, missingEvidence, scenarioBreaches, decisionReady: missingEvidence === 0 }, catalogVersion: STRESS_CATALOG_VERSION, total: results.length,
    passed: results.filter(result => result.status === "PASS").length,
    failed: results.filter(result => result.status === "FAIL").length,
    unavailable: 0, results };
}
