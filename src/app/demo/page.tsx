"use client";

import { LiveAgentRunner } from "@/components/LiveAgentRunner";
import { InvestigationWorkspace } from "@/components/InvestigationWorkspace";
import { useState } from "react";
import Link from "next/link";
import { agentRoles } from "@/lib/agentRoles";
import { STRESS_CATALOG_VERSION, STRESS_QUESTIONS } from "@/modules/ai/simulation/questions";
import { Icon } from "@/components/Icon";

const stages = [
  { input: "Validated testnet token and ordered price history", output: "Technical indicators, confidence and market recommendation", gap: "Network/token binding and freshness are validated. A trusted live source adapter and an evaluated pretrained artifact still need configuration." },
  { input: "Token address and chain ID", output: "Verification checks, warnings and security risk", gap: "Provider failure remains unknown. Source screening only runs when source is supplied; holder and permission checks still need owner adapters." },
  { input: "Pool lookup and market context", output: "Depth, volume and liquidity risk", gap: "Synthetic pool depth and history were removed. Missing quote impact and historical measurements remain unavailable." },
  { input: "Earlier specialist reports", output: "Contradictions, stale evidence and missing-data findings", gap: "Report checks do not establish ENS identity or cryptographic provenance." },
  { input: "Market and liquidity findings", output: "100 deterministic scenario checks with itemized costs", gap: "Scenario assumptions are analysis, not observed outcomes or executable quotes. All 100 questions retain pass, fail or unavailable answers." },
  { input: "The preceding five reports", output: "Synthesized agent recommendation", gap: "The recommendation grants no execution authority. LangGraph invokes policy after five-specialist synthesis. ENS signatures, HCS proof and execution authorization remain separate gates." },
];

export default function DemoPage() {
  const [selected, setSelected] = useState(0);
  const [category, setCategory] = useState("all");
  const [questionFilter, setQuestionFilter] = useState("");
  const questions = STRESS_QUESTIONS.filter(question => (category === "all" || question.category === category) && question.question.toLowerCase().includes(questionFilter.toLowerCase()));
  const [checking, setChecking] = useState(false);
  const [availability, setAvailability] = useState<string | null>(null);
  const role = agentRoles[selected];
  const stage = stages[selected];

  async function checkAvailability() {
    setChecking(true);
    setAvailability(null);
    try {
      const response = await fetch("/api/analysis-preview", { credentials: "same-origin", cache: "no-store" });
      setAvailability(response.status === 503
        ? "Backend unavailable (HTTP 503). No transaction was submitted."
        : response.ok ? "Read-only analysis route reachable (HTTP 200). Use the runner above to view reports." : `Backend returned HTTP ${response.status}.`);
    } catch {
      setAvailability("Could not reach the backend. No investigation result is available.");
    } finally { setChecking(false); }
  }

  return <>
    <div className="breadcrumb">Workspace <span>/</span> Agent walkthrough</div>
    <section className="page-intro demo-intro"><p className="eyebrow">LIVE TESTNET ANALYSIS</p><h1>Understand the evidence before the trade.</h1><p>Analyze live market history, token controls and downside assumptions with six specialist stages.</p></section>
    <div className="availability-notice"><Icon name="lock" size={18} /><p><strong>Read-only agent runner available below.</strong> The public analysis reads SaucerSwap Testnet candles and Mirror Node controls for wrapped HBAR. Missing trade costs remain visible; analysis never authorizes a swap.</p></div>
    <InvestigationWorkspace />
    <details><summary>Public token-only diagnostic (no stored trade quote)</summary><LiveAgentRunner /></details>
    <section className="demo-layout" aria-label="Current agent sequence">
      <div className="panel demo-sequence"><div className="table-heading"><div><h2>Current execution order</h2><p>LangGraph · first three specialists run in parallel</p></div></div>
        <ol>{agentRoles.map((agent, index) => <li key={agent.id}><button type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}><span className="demo-step">{index + 1}</span><Icon name={agent.icon} size={18} /><span>{agent.name}</span><span className="demo-code-label">Inspect</span></button></li>)}</ol>
      </div>
      <article className="panel demo-detail" aria-live="polite"><p className="eyebrow">{selected < 3 ? "PARALLEL SPECIALIST" : `STAGE ${selected - 1}`} · CODE INSPECTION</p><h2>{role.name} agent</h2><p>{role.focus}</p><dl><dt>Receives</dt><dd>{stage.input}</dd><dt>Produces in the prototype</dt><dd>{stage.output}</dd><dt>Integration gap</dt><dd>{stage.gap}</dd></dl><div className="review-note"><Icon name="file" size={16} />No live report, source timestamp or signed identity is loaded.</div></article>
    </section>
    <section className="demo-gates" aria-labelledby="demo-gates-title"><div className="section-heading"><h2 id="demo-gates-title">After the agents: three independent gates</h2></div><div className="accountability-grid">
      <article className="lifecycle-card"><p className="eyebrow">01 / POLICY</p><h3>Deterministic review</h3><p>Versioned policy now runs after Decision and checks report schemas, source freshness, missing evidence and risk boundaries. Shared signed-report integration remains pending.</p><span className="lifecycle-state">Connected · execution stays blocked</span></article>
      <article className="lifecycle-card"><p className="eyebrow">02 / EXECUTION</p><h3>Authorize each action</h3><p>Requires signed login, verified HCS decision proof, a stored intent, current quote and transaction guards.</p><span className="lifecycle-state">Unavailable · no swap controls</span></article>
      <article className="lifecycle-card"><p className="eyebrow">03 / EVALUATION</p><h3>Measure the forecast</h3><p>Requires a signed commitment before observation, durable scheduling, reveal verification and a reproducible outcome source.</p><span className="lifecycle-state">No committed prediction</span></article>
    </div></section>
    <section className="panel stress-catalog" aria-labelledby="stress-catalog-title">
      <div className="table-heading"><div><h2 id="stress-catalog-title">100 fixed simulation questions</h2><p>{STRESS_CATALOG_VERSION} · Scenario definitions, not live findings</p></div></div>
      <p className="stress-explanation">Each question has a deterministic evaluator. Economic checks require the actual trade valuation, all itemized costs and a current quote. Missing evidence produces unavailable answers. A passed scenario is not a promise of profit.</p>
      <div className="stress-controls"><label>Category<select value={category} onChange={event => setCategory(event.target.value)}><option value="all">All categories</option>{[...new Set(STRESS_QUESTIONS.map(question => question.category))].map(item => <option key={item} value={item}>{item}</option>)}</select></label><label>Find a question<input value={questionFilter} onChange={event => setQuestionFilter(event.target.value)} placeholder="Search scenario questions" /></label></div>
      <p className="stress-count">{questions.length} of 100 questions</p>
      <ol className="stress-questions">{questions.map(question => <li key={question.id}><span>{question.id} / {question.category}</span><p>{question.question}</p></li>)}</ol>
      {questions.length === 0 && <p className="stress-explanation">No questions match this filter.</p>}
    </section>
    <section className="panel demo-backend"><div><h2>Check the actual backend</h2><p>This checks the public read-only graph and network metadata route. It cannot submit a transaction.</p></div><button className="button button-primary" disabled={checking} onClick={checkAvailability}>{checking ? "Checking…" : "Check availability"}</button>{availability && <p role="status">{availability}</p>}</section>
    <div className="demo-links"><Link className="button button-secondary" href="/">Prepare a trade draft</Link><Link className="button button-secondary" href="/agents">View identity requirements</Link></div>
  </>;
}
