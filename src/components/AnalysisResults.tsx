"use client";
import { EconomicPanel, ProposalResultSchema } from "./EconomicPanel";
import { useState } from "react";
import { z } from "zod";
import { agentRoles } from "@/lib/agentRoles";
import { LiquidityIdentityProof, LiquidityIdentitySchema } from "./LiquidityIdentityProof";
const Report = z.object({ status: z.enum(["AVAILABLE", "PARTIAL", "UNAVAILABLE"]), recommendation: z.string(), riskScore: z.number().finite().optional(), reasoning: z.string(), evidence: z.array(z.object({ value: z.union([z.string(), z.number()]), source: z.string(), observedAt: z.string() })) });
export const AnalysisResultSchema = z.object({
  liquidityIdentity: LiquidityIdentitySchema.optional(),
  proposal: ProposalResultSchema.optional(),
  instrument: z.object({ name: z.string(), tokenId: z.string(), network: z.string(), note: z.string() }).optional(),
  providerFacts: z.unknown().optional(), currentPrice: z.number().finite().optional(), poolLiquidity: z.number().finite().optional(), volume24h: z.number().finite().optional(),
  chartHistory: z.array(z.object({ timestamp: z.number(), price: z.number().finite().positive() })).optional(),
  completedStages: z.array(z.string()), errors: z.array(z.string()),
  marketReport: Report, securityReport: Report, liquidityReport: Report, redteamReport: Report, simulationReport: Report, decisionReport: Report,
  policy: z.object({ decision: z.string(), executionEligible: z.literal(false), executionBlockers: z.array(z.string()) }),
  stressResults: z.object({ total: z.number(), passed: z.number(), failed: z.number(), unavailable: z.number(), validation: z.object({ passed: z.number(), failed: z.number(), missingEvidence: z.number(), scenarioBreaches: z.number(), decisionReady: z.boolean() }).optional(), results: z.array(z.object({ validationStatus: z.enum(["PASS", "FAIL"]).optional(), failureKind: z.enum(["MISSING_EVIDENCE", "SCENARIO_LIMIT"]).optional(), id: z.string(), question: z.string(), category: z.string().optional(), status: z.string(), reason: z.string(), metrics: z.record(z.string(), z.string()).optional() })) }),
});
export type AnalysisResult = z.infer<typeof AnalysisResultSchema>;
const money = (v: number | undefined) => v === undefined ? "Not measured" : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v < 1 ? 6 : 2 }).format(v);
const date = (v: number) => new Date(v).toISOString().slice(5, 16).replace("T", " ");
function PriceChart({ samples }: { samples: { timestamp: number; price: number }[] }) {
  if (samples.length < 2) return <p>No verified price series was returned. No chart is generated.</p>;
  const low = Math.min(...samples.map(p => p.price)), high = Math.max(...samples.map(p => p.price));
  const span = high - low || low * .01;
  const first = samples[0], last = samples.at(-1)!;
  const points = samples.map(p => `${70 + (p.timestamp - first.timestamp) / (last.timestamp - first.timestamp || 1) * 600},${190 - (p.price - low) / span * 145}`).join(" ");
  return <figure className="analysis-chart"><figcaption><strong>Observed price history</strong><span>USD per token · UTC · {samples.length} provider observations</span></figcaption>
    <svg viewBox="0 0 720 250" role="img" aria-label={`Observed price from ${money(first.price)} to ${money(last.price)}; time in UTC, price in USD per token`}>
      {[0, .5, 1].map(n => <g key={n}><line x1="70" x2="670" y1={190 - n * 145} y2={190 - n * 145} stroke="var(--line)" /><text x="65" y={194 - n * 145} textAnchor="end">{(low + n * span).toFixed(5)}</text></g>)}
      <polyline points={points} fill="none" stroke="var(--accent)" strokeWidth="2.5" />
      <text x="70" y="216">{date(first.timestamp)}</text><text x="670" y="216" textAnchor="end">{date(last.timestamp)}</text><text x="370" y="241" textAnchor="middle">Observation time (UTC)</text><text x="70" y="20">Price (USD / token)</text>
    </svg><p>Source: SaucerSwap Testnet candles. Indicative testnet valuation; not a redeemable USD balance or execution quote.</p>
  </figure>;
}
export function AnalysisResults({ result }: { result: AnalysisResult }) {
  const [selected, setSelected] = useState("market");
  const [filter, setFilter] = useState("ALL");
  const reports = agentRoles.map(role => ({ ...role, report: result[`${role.id}Report` as "marketReport"] }));
  const active = reports.find(role => role.id === selected)!;
  const ready = reports.filter(role => role.report.status === "AVAILABLE").length;
  const stress = result.stressResults;
  const validation = stress.validation ?? { passed: stress.passed, failed: stress.failed + stress.unavailable, missingEvidence: stress.unavailable, scenarioBreaches: stress.failed, decisionReady: stress.unavailable === 0 };
  const checkPassed = (item: typeof stress.results[number]) => item.validationStatus === "PASS" || (!item.validationStatus && item.status === "PASS");
  const checkMissing = (item: typeof stress.results[number]) => item.failureKind === "MISSING_EVIDENCE" || item.status === "UNAVAILABLE";
  return <section className="analysis-output" aria-label="Analysis results" aria-live="polite">
    {result.proposal && <EconomicPanel proposal={result.proposal} />}
    <header className="analysis-heading"><div><p className="eyebrow">EVIDENCE-BASED ANALYSIS</p><h2>{result.instrument?.name ?? "Token investigation"}</h2><p>{result.instrument ? `${result.instrument.network} · ${result.instrument.tokenId}` : "Read-only specialist review"}</p></div><span className="subtle-badge">{ready}/6 complete · {6 - ready} need more evidence</span></header>
    {result.instrument && <p>{result.instrument.note}</p>}
    <ol className="analysis-workflow" aria-label="Analysis workflow">{["Collect live sources", "Parallel specialists", "Challenge findings", "Stress assumptions", "Synthesize & review"].map((step, i) => <li key={step}><span>{i + 1}</span>{step}</li>)}</ol>
    <LiquidityIdentityProof proof={result.liquidityIdentity} />
    <div className="analysis-stats">{[["Indicative price", money(result.currentPrice)], ["Observed liquidity", money(result.poolLiquidity)], ["24 closed-hour volume", money(result.volume24h)], ["Stress requirements met", `${validation.passed}/${stress.total} checks`]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <div className="analysis-visuals"><PriceChart samples={result.chartHistory ?? []} /><section className="analysis-chart"><h3>Heuristic risk by specialist</h3><p>Score / 100 · not a loss probability</p>{reports.map(role => <div className="analysis-risk" key={role.id}><span>{role.name}</span>{role.report.riskScore === undefined ? <em>Not computed</em> : <><div><span style={{ width: `${role.report.riskScore}%` }} /></div><strong>{role.report.riskScore}</strong></>}</div>)}<p>Unknown scores are omitted, never drawn as zero risk.</p></section></div>
    <section className="analysis-findings"><h3>Specialist findings</h3><div className="analysis-agent-tabs" aria-label="Select specialist">{reports.map(role => <button type="button" aria-label={`${role.name}: ${role.report.status === "AVAILABLE" ? "Evidence analyzed" : role.report.status === "PARTIAL" ? "Partial analysis" : "Missing source"}`} aria-pressed={selected === role.id} key={role.id} onClick={() => setSelected(role.id)}>{role.name}<small>{role.report.status === "AVAILABLE" ? "Evidence analyzed" : role.report.status === "PARTIAL" ? "Partial analysis" : "Missing source"}</small></button>)}</div>
      <article><h3>{active.name} findings</h3><p>{active.report.reasoning}</p><h4>Evidence and source timestamps</h4>{active.report.evidence.length ? <ul className="analysis-evidence">{active.report.evidence.map((item, index) => <li key={index}><p>{String(item.value)}</p><small>{item.source} · {new Date(item.observedAt).toISOString()}</small></li>)}</ul> : <p>No source observations are attached to this specialist. Its conclusion is withheld.</p>}</article>
    </section>
    <section className="analysis-stress"><h3>100-question stress validation</h3><p><strong>{validation.passed} PASS · {validation.failed} FAIL</strong> — {validation.scenarioBreaches} measured breaches; {validation.missingEvidence} missing-evidence failures.</p>
      <p>{validation.decisionReady ? "Evidence validation complete. Review failed scenario limits before drawing a conclusion." : "Decision readiness: FAIL. Required evidence is missing, so a favorable trade conclusion is withheld."} Missing evidence fails validation; it does not prove a financial loss.</p>
      <div className="analysis-coverage" role="img" aria-label={`${validation.passed} validation passes, ${validation.failed} validation failures: ${validation.scenarioBreaches} measured breaches and ${validation.missingEvidence} missing-evidence failures`}><span style={{ width: `${validation.passed / stress.total * 100}%` }} /><span className="coverage-fail" style={{ width: `${validation.scenarioBreaches / stress.total * 100}%` }} /><span className="coverage-missing" style={{ width: `${validation.missingEvidence / stress.total * 100}%` }} /></div>
      <label>Show stress questions<select value={filter} onChange={e => setFilter(e.target.value)}><option value="ALL">All checks</option><option value="PASS">Passed validation</option><option value="FAIL">Failed validation</option><option value="UNAVAILABLE">Missing evidence</option></select></label>
      <div className="analysis-stress-list">{stress.results.filter(item => filter === "ALL" || (filter === "UNAVAILABLE" ? checkMissing(item) : filter === "PASS" ? checkPassed(item) : !checkPassed(item))).map(item => <details key={item.id}><summary>{item.id} · {checkPassed(item) ? "PASS" : "FAIL"} — {checkMissing(item) ? "Missing evidence" : "Measured check"} — {item.question}</summary><p>{item.reason}</p>{item.status === "UNAVAILABLE" && <p>Financial outcome: UNKNOWN. Validation failed because required inputs were not supplied; no loss or benefit amount was calculated.</p>}{item.metrics && <dl>{Object.entries(item.metrics).map(([key, value]) => <div key={key}><dt>{key.replace(/([A-Z])/g, " $1")}</dt><dd>{value}{key.endsWith("UsdMicros") ? " micro-USD" : ""}</dd></div>)}</dl>}</details>)}</div>
    </section>
    <aside className="analysis-verdict"><h3>Analysis conclusion: {result.proposal?.economicAssessment.decision ?? result.policy.decision}</h3><p>{result.decisionReport.status === "PARTIAL" ? "Useful findings are available, but quote, trade-size or cost evidence is incomplete. No final trade recommendation is issued." : "Review specialist evidence before drawing a trade conclusion."}</p><details><summary>Execution and identity requirements</summary><ul>{result.policy.executionBlockers.map(item => <li key={item}>{item}</li>)}</ul></details></aside>
    {result.errors.length > 0 && <details><summary>Source diagnostics</summary>{result.errors.map(item => <p key={item}>{item}</p>)}</details>}
    {result.providerFacts != null && <details><summary>Raw provider data (technical details)</summary><pre>{JSON.stringify(result.providerFacts, null, 2)}</pre></details>}
  </section>;
}
