"use client";
import { z } from "zod";
import { formatUnits } from "viem";
export const ProposalResultSchema = z.object({
  comparisonId: z.string(), checkedAt: z.string(), scope: z.string(), diagnostics: z.array(z.string()), sourceLinks: z.array(z.string()),
  token: z.object({ tokenId: z.string(), symbol: z.string(), name: z.string(), decimals: z.number() }).nullable(),
  pools: z.array(z.object({ contractId: z.string(), hbarReserveTinybar: z.string().regex(/^\d+$/), usdcReserveRaw: z.string().regex(/^\d+$/), inputExceedsHbarReserve: z.boolean() })),
  economicAssessment: z.object({ decision: z.enum(["PASS", "FAIL"]), executionEligible: z.literal(false),
    proposal: z.object({ amountInTinybar: z.string().regex(/^\d+$/), serviceFeeTinybar: z.string().regex(/^\d+$/), tokenOut: z.string() }),
    checks: z.array(z.object({ id: z.string(), status: z.enum(["PASS", "FAIL"]), reason: z.string(), failureKind: z.string().optional() })),
  }),
});
export function EconomicPanel({ proposal }: { proposal: z.infer<typeof ProposalResultSchema> }) {
  const gate = proposal.economicAssessment;
  const names: Record<string, string> = { "incremental-user-benefit": "User surplus: AI improvement > 5 HBAR", "service-margin": "Service margin: operating cost < 5 HBAR", "red-team": "Red-team risk assessment", "scenario-simulation": "Complete scenario risk assessment" };
  return <section className="economic-panel" aria-labelledby="economic-title">
    <div className="analysis-heading"><div><p className="eyebrow">PROPOSED TRADE · NO EXECUTION</p><h2 id="economic-title">Economic decision: {gate.decision}</h2><p>{formatUnits(BigInt(gate.proposal.amountInTinybar), 8)} HBAR → USDC ({gate.proposal.tokenOut})</p></div><span className="subtle-badge">AI tariff {formatUnits(BigInt(gate.proposal.serviceFeeTinybar), 8)} HBAR · not charged</span></div>
    <p>PASS requires positive user surplus after the AI tariff, positive service margin after all measured operating costs, and both risk assessments passing. Break-even fails. Testnet USDC is not assumed to equal USD 1.</p>
    <div className="economic-comparison"><div><h3>Standard swap</h3><strong>No executable quote recorded</strong><p>Baseline: predeclared direct route at the same amount, actor and liquidity snapshot.</p></div><div><h3>AI-selected swap</h3><strong>No optimized quote recorded</strong><p>AI improvement is unproven. No uplift or profitable route is assumed.</p></div></div>
    <h3>Required economic and risk checks</h3><ul className="economic-checks">{gate.checks.map(check => <li key={check.id}><strong>{check.status} · {names[check.id] ?? check.id}</strong><p>{check.reason}</p>{check.failureKind === "MISSING_EVIDENCE" && <small>Insufficient evidence; no financial loss or zero-cost measurement is inferred.</small>}</li>)}</ul>
    <h3>Available direct-pool evidence</h3>{proposal.pools.length ? proposal.pools.map(pool => <div className="economic-pool" key={pool.contractId}><p>Pool {pool.contractId} · reported reserves: <strong>{formatUnits(BigInt(pool.hbarReserveTinybar), 8)} HBAR / {formatUnits(BigInt(pool.usdcReserveRaw), 6)} USDC</strong></p><p>{pool.inputExceedsHbarReserve ? "Liquidity concern: the proposed input exceeds this pool’s reported HBAR-side reserve. A reserve-based approximation is not used as an executable quote." : "Input is below the reported HBAR-side reserve. This alone does not establish acceptable price impact."}</p></div>) : <p>No matching direct-pool inventory was verified.</p>}
    <p>{proposal.scope}</p><p>Token verification: {proposal.token ? `${proposal.token.name} / ${proposal.token.symbol} / ${proposal.token.tokenId} / ${proposal.token.decimals} decimals` : "Not verified"} · checked {proposal.checkedAt}</p>
    {proposal.diagnostics.map(item => <p key={item}>{item}</p>)}<details><summary>Sources and comparison reference</summary><p>{proposal.comparisonId}</p><ul>{proposal.sourceLinks.map(link => <li key={link}><a href={link} target="_blank" rel="noreferrer">{link}</a></li>)}</ul></details>
  </section>;
}
