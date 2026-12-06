"use client";
import type { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import Link from "next/link";
import { deriveRunView, needsFreshRun, quoteDeadline } from "@/lib/run-view";
import { useNow } from "./useNow";
import { ProgressBar } from "./ProgressBar";
import { ReviewPanel } from "./ReviewPanel";

type State = z.infer<typeof TradeAnalysisStatusSchema>;

/** One live card: what is happening now, where the run is, and the few facts a user needs. */
export function RunStatusWidget({ state, onChanged, onRerun }: { state: State; onChanged?: () => void; onRerun?: () => void }) {
  // Tick only while the owner can still act on a live quote.
  const now = useNow(state.status === "COMPLETED" && !state.review && quoteDeadline(state) !== undefined);
  const view = deriveRunView(state, now), rerun = needsFreshRun(state, now);
  const stages = Object.values(view.stages);
  const resolved = stages.filter(stage => ["SUCCEEDED", "PARTIAL", "FAILED", "NOT_REQUESTED"].includes(stage.status)).length;
  return <section className={`run-widget run-${view.headline.tone}`} aria-label="Live status">
    <div className="run-headline" role="status" aria-live="polite">
      <span className={`run-pulse pulse-${view.headline.tone}`} aria-hidden="true" />
      <div><h2>{view.headline.title}</h2><p>{view.headline.detail}</p></div>
      {view.overridden && <span className="chip chip-waiting" title="The owner executed although the deterministic policy said REVIEW (testnet demo only).">Demo override</span>}
    </div>
    <ProgressBar label={`${resolved} of ${stages.length} lifecycle stages resolved`} value={resolved} max={stages.length} />
    <ol className="run-phases">
      {view.phases.map(phase => <li key={phase.id} className={`phase phase-${phase.tone}`} data-phase={phase.id} data-tone={phase.tone} title={phase.detail}>
        <span className="phase-dot" aria-hidden="true" /><span>{phase.label}</span>
      </li>)}
    </ol>
    {view.facts.length > 0 && <dl className="run-facts">{view.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.href ? <a href={fact.href} target="_blank" rel="noreferrer">{fact.value} ↗</a> : fact.value}</dd></div>)}</dl>}
    <ReviewPanel state={state} onChanged={onChanged} compact now={now} />
    {rerun && <div className="review-actions">{onRerun
      ? <button type="button" className="button button-primary" onClick={onRerun}>Run again with a fresh quote</button>
      : <Link className="button button-primary" href="/">Start a new analysis</Link>}</div>}
  </section>;
}
