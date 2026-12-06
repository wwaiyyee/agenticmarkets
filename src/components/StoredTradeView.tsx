"use client";
import Link from "next/link";
import { z } from "zod";
import { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { deriveRequestStages } from "@/lib/request-stages";
import { LiveGraphVisualizer } from "./LiveGraphVisualizer";
import { AnalysisResults } from "./AnalysisResults";
import { ReviewPanel } from "./ReviewPanel";
import { RequestStageTracker } from "./RequestStageTracker";
export function StoredTradeView({ state, onChanged }: { state: z.infer<typeof TradeAnalysisStatusSchema>; onChanged?: () => void }) {
  const telemetry = state.telemetry ?? state.result?.telemetry;
  const tracker = <RequestStageTracker state={state} />;
  const graph = <LiveGraphVisualizer investigationState={state.status} completedStages={state.result?.analysis.completedStages ?? []}
    reports={state.result ? { market: state.result.analysis.marketReport, security: state.result.analysis.securityReport, liquidity: state.result.analysis.liquidityReport, redteam: state.result.analysis.redteamReport, simulation: state.result.analysis.simulationReport, decision: state.result.analysis.decisionReport } : telemetry?.reports ?? {}}
    topology={telemetry?.topology} progress={state.progress} events={telemetry?.events ?? []} agentMessages={telemetry?.agentMessages ?? []} redTeamChallenges={telemetry?.redTeamChallenges ?? []} reinvestigationRound={telemetry?.reinvestigationRound ?? 0} />;
  const diagnostics = <details className="panel demo-detail saved-quote">
    <summary>Technical progress and agent activity</summary>
    {tracker}
    {graph}
  </details>;
  if (state.status === "RUNNING") {
    const { current } = deriveRequestStages(state);
    return <>
    <section className="panel demo-detail" role="status">
      <h2>Preparing your report</h2>
      <progress aria-label="Analysis in progress" />
      {current && <p>Current step: {current.label}</p>}
      <p>This page updates automatically. You can also come back through <Link href="/history">Reports</Link>.</p>
    </section>
    {diagnostics}
  </>;
  }
  if (state.status === "ERROR") return <>
    <section className="panel demo-detail">
      <h2>Analysis interrupted</h2>
      <p role="alert">This report could not be completed.</p>
      <Link href="/">Check another trade</Link>
      {state.error && <details><summary>Error details</summary><p>{state.error}</p></details>}
    </section>
    {diagnostics}
  </>;
  if (!state.result) return <p role="alert">Completed result unavailable.</p>;
  const { trade, analysis } = state.result;
  const quote = trade.quoteResult;
  const decisions: Record<string, string> = { REJECT: "Trade flagged", REVIEW: "Review recommended", APPROVE: "Analysis recommends approval" };
  const decision = decisions[analysis.policy.decision] ?? "Review report";
  const network = trade.request.network === "hedera-testnet" ? "Hedera Testnet" : "Ethereum Sepolia";
  return <>
    <section className="panel demo-detail">
      <p className="eyebrow">ANALYSIS COMPLETE · {network}</p>
      <h2>{decision}</h2>
      <p>{analysis.instrument?.name ?? trade.request.tokenOut}</p>
      <p>{quote.status === "AVAILABLE" ? "A quote was saved with this report." : "A quote is unavailable for this report."}</p>
      <Link href="/history">Back to reports</Link>
    </section>
    <ReviewPanel state={state} onChanged={onChanged} />
    <AnalysisResults result={analysis} />
    {diagnostics}
    <details className="panel demo-detail saved-quote">
      <summary>Quote, signer, and report details</summary>
      <p className="trade-reference">{trade.investigationId}</p>
    <dl><dt>Network / pair</dt><dd>{trade.request.network} · {trade.request.tokenIn} → {trade.request.tokenOut}</dd><dt>Proposed input (raw units)</dt><dd>{trade.request.amountIn}</dd></dl>
    {quote.status === "AVAILABLE" ? <><p>Saved provider snapshot. Fetch a new quote before any future execution.</p><dl><dt>Provider / route</dt><dd>{quote.quote.provider} · {quote.quote.routeSummary}</dd><dt>Expected output (raw destination units)</dt><dd>{quote.quote.expectedOut}</dd><dt>Minimum output (raw destination units)</dt><dd>{quote.quote.minOut}</dd><dt>Quoted price impact</dt><dd>{quote.quote.priceImpactBps} basis points</dd><dt>Quoted fee component</dt><dd>{quote.quote.feeAmount} {quote.quote.feeUnit} · not total operating cost</dd><dt>Quote deadline (UTC)</dt><dd>{quote.quote.expiresAt}</dd><dt>Quote identifier</dt><dd>{quote.quote.quoteId}</dd></dl></> : <p role="status">Quote unavailable: {quote.reason}</p>}
    <h3>Economic decision: {trade.economicDecision}</h3><ul>{trade.economicReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
    <details><summary>Resolved ENS roster ({trade.roster.length})</summary>{trade.roster.length ? <ul>{trade.roster.map(identity => <li key={identity.ensName}>{identity.ensName} · {identity.role} · {identity.signingAddress}</li>)}</ul> : <p>Roster discovery unavailable. Per-report verification appears below.</p>}</details>
    <details><summary>Per-agent ENS report signatures</summary>{["market", "security", "liquidity", "redteam", "simulation", "decision"].map(role => {
      const identity = analysis.reportIdentities?.[role as "market"];
      return <div key={role}><h4>{role}: {identity?.status ?? "UNVERIFIED"}</h4>{identity?.status === "FAILED" && <p>{identity.reason}</p>}{identity?.status === "VERIFIED" && <><p>ENS: {identity.signedReport.report.identitySnapshot.ensName}</p><p className="trade-reference">Report digest: {identity.signedReport.reportHash}</p><details><summary>Signed report envelope</summary><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(identity.signedReport, null, 2)}</pre></details></>}</div>;
    })}</details>
    <details><summary>Report version history ({telemetry?.reportVersions?.length ?? 0})</summary>{telemetry?.reportVersions?.map(report => <article key={report.reportId}><h4>{report.agentRole} · version {report.version} · {report.status}</h4><p>{report.createdAt}</p><p>{report.summary}</p><p>Evidence: {report.evidenceIds.join(", ") || "No registered evidence"}</p><details><summary>Full version</summary><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(report, null, 2)}</pre></details></article>) ?? <p>No versions recorded.</p>}</details>
    </details>
  </>;
}
