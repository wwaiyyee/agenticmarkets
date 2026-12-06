"use client";
import { z } from "zod";
import { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { AnalysisResults } from "./AnalysisResults";
import { RunStatusWidget } from "./RunStatusWidget";
import { AgentFlow } from "./AgentFlow";
import { RequestStageTracker } from "./RequestStageTracker";
export function StoredTradeView({ state, onChanged, onRerun }: { state: z.infer<typeof TradeAnalysisStatusSchema>; onChanged?: () => void; onRerun?: () => void }) {
  const telemetry = state.telemetry ?? state.result?.telemetry;
  const top = <><RunStatusWidget state={state} onChanged={onChanged} onRerun={onRerun} /><AgentFlow state={state} /></>;
  if (state.status !== "COMPLETED") return <>{top}<details className="tech-details"><summary>Full technical record</summary><RequestStageTracker state={state} /></details></>;
  if (!state.result) return <p role="alert">Completed result unavailable.</p>;
  const { trade, analysis } = state.result, quote = trade.quoteResult;
  return <>{top}<details className="tech-details"><summary>Full technical record</summary>
    <RequestStageTracker state={state} />
    <section className="panel demo-detail saved-quote"><p className="eyebrow">SAVED READ-ONLY INVESTIGATION</p><h2>Quote and economic eligibility</h2><p className="trade-reference">{trade.investigationId}</p>
    <dl><dt>Network / pair</dt><dd>{trade.request.network} · {trade.request.tokenIn} → {trade.request.tokenOut}</dd><dt>Proposed input (raw units)</dt><dd>{trade.request.amountIn}</dd></dl>
    {quote.status === "AVAILABLE" ? <><dl><dt>Provider / route</dt><dd>{quote.quote.provider} · {quote.quote.routeSummary}</dd><dt>Expected output (raw destination units)</dt><dd>{quote.quote.expectedOut}</dd><dt>Minimum output (raw destination units)</dt><dd>{quote.quote.minOut}</dd><dt>Quoted price impact</dt><dd>{quote.quote.priceImpactBps} basis points</dd><dt>Quoted fee component</dt><dd>{quote.quote.feeAmount} {quote.quote.feeUnit} · not total operating cost</dd><dt>Quote deadline (UTC)</dt><dd>{quote.quote.expiresAt}</dd><dt>Quote identifier</dt><dd>{quote.quote.quoteId}</dd></dl></> : <p role="status">Quote unavailable: {quote.reason}</p>}
    <h3>Economic decision: {trade.economicDecision}</h3><ul>{trade.economicReasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
    <details><summary>Resolved ENS roster ({trade.roster.length})</summary>{trade.roster.length ? <ul>{trade.roster.map(identity => <li key={identity.ensName}>{identity.ensName} · {identity.role} · {identity.signingAddress}</li>)}</ul> : <p>Roster discovery unavailable.</p>}</details>
    <details><summary>Per-agent ENS report signatures</summary>{["market", "security", "liquidity", "redteam", "simulation", "decision"].map(role => {
      const identity = analysis.reportIdentities?.[role as "market"];
      return <div key={role}><h4>{role}: {identity?.status ?? "UNVERIFIED"}</h4>{identity?.status === "FAILED" && <p>{identity.reason}</p>}{identity?.status === "VERIFIED" && <><p>ENS: {identity.signedReport.report.identitySnapshot.ensName}</p><p className="trade-reference">Report digest: {identity.signedReport.reportHash}</p></>}</div>;
    })}</details>
    <details><summary>Report version history ({telemetry?.reportVersions?.length ?? 0})</summary>{telemetry?.reportVersions?.map(report => <article key={report.reportId}><h4>{report.agentRole} · version {report.version} · {report.status}</h4><p>{report.summary}</p></article>) ?? <p>No versions recorded.</p>}</details>
    </section><AnalysisResults result={analysis} /></details></>;
}
