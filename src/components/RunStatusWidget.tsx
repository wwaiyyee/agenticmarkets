"use client";
import type { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { deriveRunView } from "@/lib/run-view";
import { ReviewPanel } from "./ReviewPanel";

type State = z.infer<typeof TradeAnalysisStatusSchema>;

/** One live card: what is happening now, where the run is, and the few facts a user needs. */
export function RunStatusWidget({ state, onChanged }: { state: State; onChanged?: () => void }) {
  const view = deriveRunView(state);
  return <section className={`run-widget run-${view.headline.tone}`} aria-label="Live status">
    <div className="run-headline" role="status" aria-live="polite">
      <span className={`run-pulse pulse-${view.headline.tone}`} aria-hidden="true" />
      <div><h2>{view.headline.title}</h2><p>{view.headline.detail}</p></div>
      {view.overridden && <span className="chip chip-waiting" title="The owner executed although the deterministic policy said REVIEW (testnet demo only).">Demo override</span>}
    </div>
    <ol className="run-phases">
      {view.phases.map(phase => <li key={phase.id} className={`phase phase-${phase.tone}`} data-phase={phase.id} data-tone={phase.tone} title={phase.detail}>
        <span className="phase-dot" aria-hidden="true" /><span>{phase.label}</span>
      </li>)}
    </ol>
    {view.facts.length > 0 && <dl className="run-facts">{view.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.href ? <a href={fact.href} target="_blank" rel="noreferrer">{fact.value} ↗</a> : fact.value}</dd></div>)}</dl>}
    <ReviewPanel state={state} onChanged={onChanged} compact />
  </section>;
}
