import { z } from "zod";

export const PROPOSAL = Object.freeze({ chainId: 296, tokenIn: "HBAR", tokenOut: "0.0.429274", amountInTinybar: "100000000000", serviceFeeTinybar: "500000000", outputDecimals: 6 });
const integer = z.string().regex(/^(0|[1-9]\d{0,59})$/);
const positive = integer.refine(v => BigInt(v) > 0n);
const time = z.string().datetime({ offset: true });
const quote = z.object({
  chainId: z.literal(296), tokenIn: z.literal("HBAR"), tokenOut: z.literal("0.0.429274"), amountInTinybar: z.literal("100000000000"),
  amountOutRawNetOfTokenFees: integer, networkFeesTinybar: integer,
  actor: z.string().regex(/^(0\.0\.[1-9]\d*|0x[a-fA-F0-9]{40})$/),
  source: z.string().min(1), evidenceRef: z.string().min(1), feeEvidenceRef: z.string().min(1),
  snapshotId: z.string().min(1), observedAt: time, expiresAt: time,
  feeBasis: z.literal("LIVE_ESTIMATE"),
}).strict();
const costRecord = z.object({ category: z.enum(["inference", "api", "blockchain", "infrastructure", "other"]),
  amountTinybar: integer, evidenceRef: z.string().min(1), observedAt: time,
  basis: z.enum(["BILLED", "METERED", "VERIFIED_NO_USAGE"]),
}).strict().superRefine((v, ctx) => {
  if (v.basis === "VERIFIED_NO_USAGE" && BigInt(v.amountTinybar) !== 0n) ctx.addIssue({ code: "custom", message: "No-usage records must have zero charge" });
});
export const EconomicEvidenceSchema = z.object({
  comparisonId: z.string().min(1),
  baselineMethod: z.string().min(1), // fixed before comparing alternatives, never cherry-picked afterward
  baseline: quote.optional(), optimized: quote.optional(),
  valuation: z.object({ tinybarPerUsdcRawNumerator: positive, denominator: positive, source: z.string().min(1), evidenceRef: z.string().min(1), observedAt: time }).strict().optional(),
  operations: z.object({ comparisonId: z.string().min(1), complete: z.literal(true),
    records: z.array(costRecord).length(5), conversionEvidenceRef: z.string().min(1),
  }).strict().optional(),
  redTeam: z.object({ comparisonId: z.string().min(1), observedAt: time, passed: z.boolean(), evidenceRefs: z.array(z.string().min(1)).min(1) }).strict().optional(),
  simulation: z.object({ comparisonId: z.string().min(1), observedAt: time, passed: z.boolean(), evaluated: z.literal(100), missing: z.literal(0), evidenceRefs: z.array(z.string().min(1)).min(1) }).strict().optional(),
}).strict();
export type EconomicEvidence = z.infer<typeof EconomicEvidenceSchema>;
export interface EconomicAssessment {
  decision: "PASS" | "FAIL"; executionEligible: false;
  proposal: typeof PROPOSAL;
  checks: { id: string; status: "PASS" | "FAIL"; reason: string; failureKind?: "MISSING_EVIDENCE" | "MEASURED_BREACH" | "INVALID_EVIDENCE" }[];
  metrics?: { incrementalValueTinybarNumerator: string; denominator: string; userBenefitAfterServiceFeeNumerator: string; operationalCostTinybar: string; serviceMarginTinybar: string };
}

/** Arithmetic/binding gate for trusted server evidence; it does not prove provider honesty,
 * collect fees, sign transactions or grant execution authorization. */
export function assessEconomics(raw: unknown, now = Date.now()): EconomicAssessment {
  const parsed = EconomicEvidenceSchema.safeParse(raw);
  const result: EconomicAssessment = { decision: "FAIL", executionEligible: false, proposal: PROPOSAL, checks: [] };
  if (!parsed.success) { result.checks.push({ id: "evidence", status: "FAIL", failureKind: "INVALID_EVIDENCE", reason: "Comparison evidence malformed; no economic value is inferred." }); return result; }
  const e = parsed.data;
  const fail = (id: string, reason: string, kind: "MISSING_EVIDENCE" | "MEASURED_BREACH" | "INVALID_EVIDENCE" = "MISSING_EVIDENCE") => result.checks.push({ id, status: "FAIL", reason, failureKind: kind });
  const fresh = (at: string) => { const age = now - Date.parse(at); return age >= 0 && age <= 60000; };
  let quoteReady = Boolean(e.baseline && e.optimized && e.valuation);
  if (!quoteReady) fail("incremental-user-benefit", "Matched baseline/optimized executable quotes, fee estimates and HBAR/USDC valuation are required. Pool reserves are not quotes.");
  else if (!fresh(e.baseline!.observedAt) || !fresh(e.optimized!.observedAt) || !fresh(e.valuation!.observedAt) ||
    Date.parse(e.baseline!.expiresAt) <= now || Date.parse(e.optimized!.expiresAt) <= now ||
    e.baseline!.snapshotId !== e.optimized!.snapshotId || e.baseline!.actor.toLowerCase() !== e.optimized!.actor.toLowerCase() || Math.abs(Date.parse(e.baseline!.observedAt) - Date.parse(e.optimized!.observedAt)) > 5000) {
    quoteReady = false; fail("incremental-user-benefit", "Quotes must be fresh, unexpired and bound to a common liquidity snapshot and comparable observation times.", "INVALID_EVIDENCE");
  }
  let costs: bigint | undefined;
  if (!e.operations) fail("service-margin", "Measured per-run inference, API, blockchain, infrastructure and other costs are not recorded. Missing costs are not zero.");
  else {
    const categories = new Set(e.operations.records.map(r => r.category));
    if (categories.size !== 5 || e.operations.comparisonId !== e.comparisonId || e.operations.records.some(r => !fresh(r.observedAt))) fail("service-margin", "Operational cost coverage, run binding or measurement timestamps are invalid.", "INVALID_EVIDENCE");
    else { costs = e.operations.records.reduce((sum, r) => sum + BigInt(r.amountTinybar), 0n);
      const passed = BigInt(PROPOSAL.serviceFeeTinybar) > costs;
      result.checks.push({ id: "service-margin", status: passed ? "PASS" : "FAIL", ...(passed ? {} : { failureKind: "MEASURED_BREACH" as const }), reason: passed ? "Measured total operating cost is strictly below the 5 HBAR tariff." : "Measured operating cost is at least the 5 HBAR tariff; the service has no positive margin." });
    }
  }
  if (quoteReady) {
    const b = e.baseline!, o = e.optimized!, v = e.valuation!;
    const denominator = BigInt(v.denominator);
    const delta = (BigInt(o.amountOutRawNetOfTokenFees) - BigInt(b.amountOutRawNetOfTokenFees)) * BigInt(v.tinybarPerUsdcRawNumerator)
      - (BigInt(o.networkFeesTinybar) - BigInt(b.networkFeesTinybar)) * denominator;
    const userNet = delta - BigInt(PROPOSAL.serviceFeeTinybar) * denominator;
    const passed = userNet > 0n;
    result.checks.push({ id: "incremental-user-benefit", status: passed ? "PASS" : "FAIL", ...(passed ? {} : { failureKind: "MEASURED_BREACH" as const }), reason: passed ? "Incremental net swap value exceeds the 5 HBAR fee; user surplus is positive under the quoted fee estimates." : "Incremental net swap value does not strictly exceed 5 HBAR. Equal outcomes and break-even fail." });
    if (costs !== undefined) result.metrics = { incrementalValueTinybarNumerator: delta.toString(), denominator: denominator.toString(), userBenefitAfterServiceFeeNumerator: userNet.toString(), operationalCostTinybar: costs.toString(), serviceMarginTinybar: (BigInt(PROPOSAL.serviceFeeTinybar) - costs).toString() };
  }
  for (const [id, evidence] of [["red-team", e.redTeam], ["scenario-simulation", e.simulation]] as const) {
    if (!evidence) fail(id, "A complete evidence-backed passing risk assessment is required.");
    else if (evidence.comparisonId !== e.comparisonId || !fresh(evidence.observedAt)) fail(id, "Risk assessment run binding or timestamp is invalid.", "INVALID_EVIDENCE");
    else result.checks.push({ id, status: evidence.passed ? "PASS" : "FAIL", ...(evidence.passed ? {} : { failureKind: "MEASURED_BREACH" as const }), reason: evidence.passed ? "Risk assessment passed on recorded evidence." : "Risk assessment failed; economic eligibility is denied." });
  }
  result.decision = result.checks.length === 4 && result.checks.every(c => c.status === "PASS") ? "PASS" : "FAIL";
  return result;
}
