"use client";
import { StressSummary } from "./StressSummary";
import { EconomicPanel } from "./EconomicPanel";
import type { AnalysisResult } from "@/lib/analysis-result-schema";
export { AnalysisResultSchema, type AnalysisResult } from "@/lib/analysis-result-schema";
import { agentRoles } from "@/lib/agentRoles";
import { LiquidityIdentityProof } from "./LiquidityIdentityProof";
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
export function AnalysisResults({ result, omitAgentReports = false, omitStress = false }: { result: AnalysisResult; omitAgentReports?: boolean; omitStress?: boolean }) {
  const reports = agentRoles.map(role => ({ ...role, report: result[`${role.id}Report` as "marketReport"] }));
  const ready = reports.filter(role => role.report.status === "AVAILABLE").length;
  const stress = result.stressResults;
  const validation = stress ? (stress.validation ?? { passed: stress.passed, failed: stress.failed + stress.unavailable, missingEvidence: stress.unavailable, scenarioBreaches: stress.failed, decisionReady: stress.unavailable === 0 }) : undefined;
  return <section className="analysis-output" aria-label="Analysis results" aria-live="polite">
    {result.proposal && <EconomicPanel proposal={result.proposal} />}
    <header className="analysis-heading"><div><p className="eyebrow">EVIDENCE-BASED ANALYSIS</p><h2>{result.instrument?.name ?? "Token investigation"}</h2><p>{result.instrument ? `${result.instrument.network} · ${result.instrument.tokenId}` : "Read-only specialist review"}</p></div><span className="subtle-badge">{ready}/6 complete · {6 - ready} need more evidence</span></header>
    {result.instrument && <p>{result.instrument.note}</p>}
    <ol className="analysis-workflow" aria-label="Analysis workflow">{["Collect live sources", "Parallel specialists", "Challenge findings", "Stress assumptions", "Synthesize & review"].map((step, i) => <li key={step}><span>{i + 1}</span>{step}</li>)}</ol>
    <LiquidityIdentityProof proof={result.liquidityIdentity} />
    <div className="analysis-stats">{[["Indicative price", money(result.currentPrice)], ["Observed liquidity", money(result.poolLiquidity)], ["24 closed-hour volume", money(result.volume24h)], ["Stress requirements met", stress && validation ? `${validation.passed}/${stress.total} checks` : "Not run"]].map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}</div>
    <div className="analysis-visuals"><PriceChart samples={result.chartHistory ?? []} /><section className="analysis-chart"><h3>Heuristic risk by specialist</h3><p>Score / 100 · not a loss probability</p>{reports.map(role => <div className="analysis-risk" key={role.id}><span>{role.name}</span>{role.report.riskScore === undefined ? <em>Not computed</em> : <><div><span style={{ width: `${role.report.riskScore}%` }} /></div><strong>{role.report.riskScore}</strong></>}</div>)}<p>Unknown scores are omitted, never drawn as zero risk.</p></section></div>
    {!omitAgentReports && <section className="analysis-findings"><h3>Specialist findings</h3>{reports.map(active => <article key={active.id} className="expanded-report"><h3>{active.name} findings</h3><p>{active.report.status} · {active.report.recommendation}</p><p>{active.report.method && `Method: ${active.report.method}. `}Heuristic strength is not a probability of profit.</p><p className="full-reasoning">{active.report.reasoning}</p><h4>Evidence and source timestamps</h4>{active.report.evidence.length ? <ul className="analysis-evidence">{active.report.evidence.map((item, index) => <li key={index}><p>{String(item.value)}</p><small>{item.source} · {item.observedAt}</small>{(item.blockRef || item.payloadDigest) && <section><h4>Source reference</h4><p>{item.blockRef}</p><p className="trade-reference">Payload digest: {item.payloadDigest ?? "Not supplied"}</p></section>}</li>)}</ul> : <p>No source observations are attached to this specialist. Its conclusion is withheld.</p>}</article>)}</section>}
    {!omitStress && <StressSummary stress={stress} />}
    <aside className="analysis-verdict"><h3>Final decision: {result.decisionReport.recommendation} {result.proposal?.economicAssessment.decision ? `(${result.proposal.economicAssessment.decision})` : `(${result.policy.decision})`}</h3><p style={{ whiteSpace: "pre-line" }}>{result.decisionReport.reasoning}</p><section className="expanded-record"><h4>Execution and identity requirements</h4><ul>{result.policy.executionBlockers.map(item => <li key={item}>{item}</li>)}</ul></section></aside>
    {result.errors.length > 0 && <section className="expanded-record"><h4>Source diagnostics</h4>{result.errors.map(item => <p key={item}>{item}</p>)}</section>}
    {result.providerFacts != null && <section className="expanded-record"><h4>Raw provider data (technical details)</h4><pre>{JSON.stringify(result.providerFacts, null, 2)}</pre></section>}
  </section>;
}
