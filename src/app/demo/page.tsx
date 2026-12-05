"use client";

import { useState } from "react";
import Link from "next/link";
import { agentRoles } from "@/lib/agentRoles";
import { Icon } from "@/components/Icon";

const stages = [
  { input: "Token symbol and price history", output: "Technical indicators, confidence and market recommendation", gap: "Price lookup uses symbols; selected testnet token identity is not bound to the source." },
  { input: "Token address and chain ID", output: "Verification checks, warnings and security risk", gap: "Hedera IDs need a native adapter; current contract analysis uses Etherscan." },
  { input: "Pool lookup and market context", output: "Depth, volume and liquidity risk", gap: "Missing pools currently trigger price-derived estimates. These cannot count as live pool evidence." },
  { input: "Earlier specialist reports", output: "Contradictions, stale evidence and missing-data findings", gap: "Report checks do not establish ENS identity or cryptographic provenance." },
  { input: "Market and liquidity findings", output: "Downside and slippage stress scenarios", gap: "Scenario assumptions are analysis, not observed outcomes or executable quotes." },
  { input: "The preceding five reports", output: "Synthesized agent recommendation", gap: "The recommendation grants no execution authority. The API did not invoke the separate policy function." },
];

export default function DemoPage() {
  const [selected, setSelected] = useState(0);
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<string | null>(null);
  const role = agentRoles[selected];
  const stage = stages[selected];

  async function checkAvailability() {
    setChecking(true);
    setAvailability(null);
    try {
      const response = await fetch("/api/investigate", { method: "POST", credentials: "same-origin", cache: "no-store" });
      setAvailability(response.status === 503
        ? "Backend confirmed unavailable (HTTP 503). No investigation, provider call or transaction was started."
        : `Unexpected backend response (HTTP ${response.status}). No verified investigation is available in this view.`);
    } catch {
      setAvailability("Could not reach the backend. No investigation result is available.");
    } finally { setChecking(false); }
  }

  return <>
    <div className="breadcrumb">Workspace <span>/</span> Agent walkthrough</div>
    <section className="page-intro"><p className="eyebrow">IMPLEMENTATION WALKTHROUGH</p><h1>Inside the six-agent review.</h1><p>Explore the current code path and the checks still needed for a live testnet investigation.</p></section>
    <div className="availability-notice"><Icon name="lock" size={18} /><p><strong>Live demo blocked.</strong> Agent functions exist, but network-bound evidence, signed identities and accountability services are not integrated. This walkthrough shows implementation structure, not generated findings.</p></div>
    <section className="demo-layout" aria-label="Current agent sequence">
      <div className="panel demo-sequence"><div className="table-heading"><div><h2>Current execution order</h2><p>Sequential functions · no LangGraph StateGraph yet</p></div></div>
        <ol>{agentRoles.map((agent, index) => <li key={agent.id}><button type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}><span className="demo-step">{index + 1}</span><Icon name={agent.icon} size={18} /><span>{agent.name}</span><span className="demo-code-label">Inspect</span></button></li>)}</ol>
      </div>
      <article className="panel demo-detail" aria-live="polite"><p className="eyebrow">STEP {selected + 1} / 6 · CODE INSPECTION</p><h2>{role.name} agent</h2><p>{role.focus}</p><dl><dt>Receives</dt><dd>{stage.input}</dd><dt>Produces in the prototype</dt><dd>{stage.output}</dd><dt>Integration gap</dt><dd>{stage.gap}</dd></dl><div className="review-note"><Icon name="file" size={16} />No live report, source timestamp or signed identity is loaded.</div></article>
    </section>
    <section className="demo-gates" aria-labelledby="demo-gates-title"><div className="section-heading"><h2 id="demo-gates-title">After the agents: three independent gates</h2></div><div className="accountability-grid">
      <article className="lifecycle-card"><p className="eyebrow">01 / POLICY</p><h3>Deterministic review</h3><p>A weighted policy function exists separately. It still needs validated evidence, integration tests and binding to the shared report contract.</p><span className="lifecycle-state">Not connected to orchestration</span></article>
      <article className="lifecycle-card"><p className="eyebrow">02 / EXECUTION</p><h3>Authorize each action</h3><p>Requires signed login, verified HCS decision proof, a stored intent, current quote and transaction guards.</p><span className="lifecycle-state">Unavailable · no swap controls</span></article>
      <article className="lifecycle-card"><p className="eyebrow">03 / EVALUATION</p><h3>Measure the forecast</h3><p>Requires a signed commitment before observation, durable scheduling, reveal verification and a reproducible outcome source.</p><span className="lifecycle-state">No committed prediction</span></article>
    </div></section>
    <section className="panel demo-backend"><div><h2>Check the actual backend</h2><p>This checks the availability gate. It does not run agents or submit a transaction.</p></div><button className="button button-primary" disabled={checking} onClick={checkAvailability}>{checking ? "Checking…" : "Check availability"}</button>{availability && <p role="status">{availability}</p>}</section>
    <div className="demo-links"><Link className="button button-secondary" href="/">Prepare a trade draft</Link><Link className="button button-secondary" href="/agents">View identity requirements</Link></div>
  </>;
}
