"use client";
import { z } from "zod";
import { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { AnalysisResults } from "./AnalysisResults";
export function StoredTradeView({ state }: { state: z.infer<typeof TradeAnalysisStatusSchema> }) {
  if (state.status === "RUNNING") return <section role="status"><label htmlFor="saved-analysis-progress">Backend analysis is running…</label><progress id="saved-analysis-progress" aria-label="Stored analysis in progress" /><p>This page checks stored status without resubmitting. Check counts appear when results are saved.</p></section>;
  if (state.status === "ERROR") return <p role="alert">{state.error ?? "Analysis interrupted. No swap submitted."}</p>;
  if (!state.result) return <p role="alert">Completed result unavailable.</p>;
  const { trade, analysis } = state.result, quote = trade.quoteResult;
  return <><section className="panel demo-detail saved-quote"><p className="eyebrow">SAVED READ-ONLY INVESTIGATION</p><h2>Quote and economic eligibility</h2><p className="trade-reference">{trade.investigationId}</p>
    <dl><dt>Network / pair</dt><dd>{trade.request.network} · {trade.request.tokenIn} → {trade.request.tokenOut}</dd><dt>Proposed input (raw units)</dt><dd>{trade.request.amountIn}</dd></dl>
    {quote.status === "AVAILABLE" ? <><p>Saved provider snapshot. Fetch a new quote before any future execution.</p><dl><dt>Provider / route</dt><dd>{quote.quote.provider} · {quote.quote.routeSummary}</dd><dt>Expected output (raw destination units)</dt><dd>{quote.quote.expectedOut}</dd><dt>Minimum output (raw destination units)</dt><dd>{quote.quote.minOut}</dd><dt>Quoted price impact</dt><dd>{quote.quote.priceImpactBps} basis points</dd><dt>Quoted fee component</dt><dd>{quote.quote.feeAmount} {quote.quote.feeUnit} · not total operating cost</dd><dt>Quote deadline (UTC)</dt><dd>{quote.quote.expiresAt}</dd><dt>Quote identifier</dt><dd>{quote.quote.quoteId}</dd></dl></> : <p role="status">Quote unavailable: {quote.reason}</p>}
    <h3>Economic decision: {trade.economicDecision}</h3><ul>{trade.economicReasons.map(reason => <li key={reason}>{reason}</li>)}</ul><p>Execution authorized: No. Service fee charged: No.</p>
    <details><summary>Resolved ENS roster ({trade.roster.length})</summary>{trade.roster.length ? <ul>{trade.roster.map(identity => <li key={identity.ensName}>{identity.ensName} · {identity.role} · {identity.signingAddress}</li>)}</ul> : <p>Roster discovery unavailable. Per-report verification appears below.</p>}</details>
  </section><AnalysisResults result={analysis} /></>;
}
