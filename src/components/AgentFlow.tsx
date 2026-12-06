"use client";
import { useState } from "react";
import type { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import type { FlowStage } from "@/lib/investigation-progress";
import type { RequestStage } from "@/lib/request-stages";
import { agentReports, deriveRunView, formatAmount, forecastAnchor, hashscanTopic, hashscanTx, summarize, toneOf, type AgentRole, type Report, type Tone } from "@/lib/run-view";

type State = z.infer<typeof TradeAnalysisStatusSchema>;
type NodeDef = { id: string; label: string; caption: string; stages: FlowStage[]; role?: AgentRole; x: number; row: number };

/** Layout follows the backend graph: data → three parallel specialists → sign/forecast → red team → simulation → decision → policy → approval → HCS → swap → score. */
const NODES: NodeDef[] = [
  { id: "data", label: "Live data", caption: "Quote & sources", stages: ["discovery", "quote", "sources"], x: 50, row: 0 },
  { id: "market", label: "Market", caption: "Price & trend", stages: ["market"], role: "market", x: 17, row: 1 },
  { id: "security", label: "Security", caption: "Token controls", stages: ["security"], role: "security", x: 50, row: 1 },
  { id: "liquidity", label: "Liquidity", caption: "Pool depth", stages: ["liquidity"], role: "liquidity", x: 83, row: 1 },
  { id: "forecast", label: "Sign & forecast", caption: "ENS + HCS", stages: ["merge", "sign", "commitment"], x: 50, row: 2 },
  { id: "redteam", label: "Red team", caption: "Challenges", stages: ["redteam", "human_review"], role: "redteam", x: 50, row: 3 },
  { id: "simulation", label: "Simulation", caption: "Stress tests", stages: ["simulation"], role: "simulation", x: 28, row: 4 },
  { id: "decision", label: "Decision", caption: "Synthesis", stages: ["decision"], role: "decision", x: 72, row: 4 },
  { id: "policy", label: "Policy", caption: "Deterministic gate", stages: ["policy"], x: 50, row: 5 },
  { id: "approval", label: "You", caption: "Approve", stages: ["review"], x: 17, row: 6 },
  { id: "hcs", label: "HCS record", caption: "Decision proof", stages: ["audit"], x: 50, row: 6 },
  { id: "swap", label: "Swap", caption: "Guarded trade", stages: ["execution"], x: 83, row: 6 },
  { id: "score", label: "Score", caption: "Brier after window", stages: ["evaluation"], x: 50, row: 7 },
];
const EDGES: [string, string, "dashed"?][] = [
  ["data", "market"], ["data", "security"], ["data", "liquidity"],
  ["market", "forecast"], ["security", "forecast"], ["liquidity", "forecast"],
  ["forecast", "redteam"], ["redteam", "simulation"], ["simulation", "decision"], ["decision", "policy"],
  ["policy", "approval"], ["approval", "hcs"], ["hcs", "swap"], ["forecast", "score", "dashed"],
];
const ROW = 96, HEIGHT = ROW * 8;
const byId = Object.fromEntries(NODES.map(node => [node.id, node]));
const TONE_LABEL: Record<Tone, string> = { done: "Done", running: "Working", waiting: "Waiting", failed: "Failed", idle: "Not started", skipped: "Skipped" };

/** Combined tone of a node's stages. Human review only runs when a challenge stays open, so its absence is not "unfinished". */
function nodeTone(stages: RequestStage[]): Tone {
  const tones = stages.filter(stage => !(stage.id === "human_review" && stage.status === "NOT_STARTED")).map(stage => toneOf(stage.status));
  if (tones.includes("failed")) return "failed";
  if (tones.includes("running")) return "running";
  if (tones.includes("waiting")) return "waiting";
  if (tones.length && tones.every(tone => tone === "skipped")) return "skipped";
  if (tones.length && tones.every(tone => tone === "done" || tone === "skipped")) return "done";
  return tones.includes("done") ? "running" : "idle";
}
const time = (iso?: string) => iso ? new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : undefined;
const verdictTone = (recommendation?: string) => recommendation === "APPROVE" ? "done" : recommendation === "REJECT" ? "failed" : "waiting";

function AgentDetail({ node, state, report, stages }: { node: NodeDef; state: State; report?: Report; stages: RequestStage[] }) {
  const analysis = state.result?.analysis, trade = state.result?.trade, continuation = state.continuation;
  const identity = node.role ? analysis?.reportIdentities?.[node.role] : undefined;
  const ens = node.role ? (identity?.status === "VERIFIED" ? identity.signedReport.report.identitySnapshot.ensName : trade?.roster.find(agent => agent.role === node.role)?.ensName) : undefined;
  const telemetry = state.telemetry ?? state.result?.telemetry;
  const last = [...stages].reverse().find(stage => stage.status !== "NOT_STARTED") ?? stages[0];
  const quote = trade?.quoteResult.status === "AVAILABLE" ? trade.quoteResult.quote : undefined;
  return <div className="agent-detail-body">
    <header><div><h3>{node.label}</h3><p>{ens ?? node.caption}</p></div>
      {node.role && <span className={`chip chip-${identity?.status === "VERIFIED" ? "done" : "idle"}`}>{identity?.status === "VERIFIED" ? "Signed ✓" : "Unsigned"}</span>}</header>
    <p className="agent-detail-stage"><span className={`dot dot-${nodeTone(stages)}`} /> {last.detail}{last.updatedAt ? <time> · {time(last.updatedAt)}</time> : null}</p>

    {node.role && (report ? <>
      <div className="agent-verdict">
        <span className={`chip chip-${verdictTone(report.recommendation)}`}>{report.recommendation}</span>
        {report.riskScore !== undefined && <div className="risk"><span>Risk {Math.round(report.riskScore)}/100</span><div className="risk-bar"><i style={{ width: `${report.riskScore}%` }} className={report.riskScore >= 65 ? "high" : report.riskScore >= 30 ? "mid" : "low"} /></div></div>}
      </div>
      <p className="agent-summary">{summarize(report.reasoning)}</p>
      {node.role === "redteam" && (telemetry?.redTeamChallenges?.length ?? 0) > 0 && <ul className="agent-list">{telemetry!.redTeamChallenges!.map(challenge => <li key={challenge.challengeId}><span className={`chip chip-${challenge.resolutionStatus === "ADDRESSED" ? "done" : "waiting"}`}>{challenge.severity}</span> {challenge.description}</li>)}</ul>}
      {node.role === "simulation" && analysis?.stressResults && <p className="agent-meta">{analysis.stressResults.passed} of {analysis.stressResults.total} stress checks passed{analysis.stressResults.validation ? ` · ${analysis.stressResults.validation.scenarioBreaches} breaches · ${analysis.stressResults.validation.missingEvidence} missing evidence` : ""}</p>}
      {report.evidence.length > 0 && <><h4>Key evidence</h4><ul className="agent-list">{report.evidence.slice(0, 3).map((item, index) => <li key={index}><strong>{String(item.value).slice(0, 80)}</strong><span>{item.source}</span></li>)}</ul></>}
    </> : <p className="agent-meta">No report yet.</p>)}

    {node.id === "data" && quote && <dl className="agent-dl"><dt>Route</dt><dd>{quote.routeSummary}</dd><dt>Expected</dt><dd>{formatAmount(quote.expectedOut, quote.tokenOut)}</dd><dt>Minimum</dt><dd>{formatAmount(quote.minOut, quote.tokenOut)}</dd><dt>Price impact</dt><dd>{quote.priceImpactBps} bps</dd><dt>Quote valid until</dt><dd>{time(quote.expiresAt)}</dd></dl>}
    {node.id === "forecast" && (() => { const anchor = forecastAnchor(state.progress?.commitment?.detail); return anchor ? <p><a href={hashscanTopic(anchor.topicId)} target="_blank" rel="noreferrer">Forecast message #{anchor.sequence} on HashScan ↗</a><br /><span className="agent-meta">The forecast stays private until it is revealed after its window.</span></p> : null; })()}
    {node.id === "policy" && analysis && <><p><span className={`chip chip-${analysis.policy.analysisRecommendation === "LOW_RISK" ? "done" : analysis.policy.analysisRecommendation === "REJECT" ? "failed" : "waiting"}`}>{analysis.policy.analysisRecommendation ?? analysis.policy.decision}</span>{analysis.policy.score !== undefined && <> · weighted risk {Math.round(analysis.policy.score)}/100</>}</p>
      {analysis.policy.reasons?.length ? <ul className="agent-list">{analysis.policy.reasons.slice(0, 4).map(reason => <li key={reason}>{reason}</li>)}</ul> : null}</>}
    {node.id === "approval" && state.review && <p>{state.review.decision === "APPROVE" ? "Approved" : "Declined"} at {time(state.review.reviewedAt)} · HCS record {state.review.authorizeAudit ? "allowed" : "not allowed"} · swap {state.review.authorizeExecution ? "allowed" : "not allowed"}</p>}
    {node.id === "hcs" && continuation?.auditReceipt && <p><a href={hashscanTopic(continuation.auditReceipt.topicId)} target="_blank" rel="noreferrer">Decision message #{continuation.auditReceipt.sequenceNumber} on HashScan ↗</a>{continuation.decision && <><br /><span className="agent-meta">Recorded decision: {continuation.decision.decision} · {continuation.decision.policyVersion}</span></>}</p>}
    {node.id === "swap" && continuation?.receipt && <p><a href={hashscanTx(continuation.receipt.network, continuation.receipt.transactionRef)} target="_blank" rel="noreferrer">{continuation.receipt.status} · view transaction ↗</a>{quote && continuation.status === "CONFIRMED" && <><br /><span className="agent-meta">Received {formatAmount(continuation.receipt.actualAmountOut ?? quote.expectedOut, quote.tokenOut)}</span></>}</p>}
  </div>;
}

export function AgentFlow({ state }: { state: State }) {
  const { stages } = deriveRunView(state);
  const reports = agentReports(state);
  const tones = Object.fromEntries(NODES.map(node => [node.id, nodeTone(node.stages.map(id => stages[id]))])) as Record<string, Tone>;
  const defaultId = NODES.find(node => tones[node.id] === "running")?.id ?? NODES.find(node => tones[node.id] === "waiting" || tones[node.id] === "failed")?.id ?? "decision";
  const [hovered, setHovered] = useState<string | null>(null), [pinned, setPinned] = useState<string | null>(null);
  const selected = byId[hovered ?? pinned ?? defaultId];
  const challenges = (state.telemetry ?? state.result?.telemetry)?.redTeamChallenges?.filter(challenge => challenge.resolutionStatus !== "ADDRESSED").length ?? 0;

  return <section className="agent-flow" aria-label="Agent flow">
    <div className="agent-graph" style={{ height: HEIGHT }} onMouseLeave={() => setHovered(null)}>
      <svg className="agent-edges" viewBox={`0 0 100 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        {EDGES.map(([from, to, style]) => {
          const a = byId[from], b = byId[to], active = tones[from] === "done" && tones[to] !== "idle";
          const y1 = a.row * ROW + ROW / 2, y2 = b.row * ROW + ROW / 2;
          const path = a.row === b.row ? `M ${a.x} ${y1} L ${b.x} ${y2}` : `M ${a.x} ${y1} C ${a.x} ${(y1 + y2) / 2}, ${b.x} ${(y1 + y2) / 2}, ${b.x} ${y2}`;
          return <path key={`${from}-${to}`} d={path} className={`edge${active ? " edge-active" : ""}${style ? " edge-dashed" : ""}`} vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      {NODES.map(node => {
        const report = node.role ? reports[node.role] : undefined, tone = tones[node.id];
        return <button key={node.id} type="button" className={`agent-node node-${tone}${selected.id === node.id ? " node-selected" : ""}`}
          style={{ left: `${node.x}%`, top: node.row * ROW + ROW / 2 }} aria-pressed={pinned === node.id}
          aria-label={`${node.label}: ${TONE_LABEL[tone]}`} data-stage-node={node.id} data-tone={tone}
          onMouseEnter={() => setHovered(node.id)} onFocus={() => setHovered(node.id)} onBlur={() => setHovered(null)}
          onClick={() => setPinned(current => current === node.id ? null : node.id)}>
          <span className="node-title">{node.label}{node.id === "redteam" && challenges > 0 && <span className="node-badge" title="Unresolved challenges">{challenges}</span>}</span>
          <span className="node-caption">{report?.riskScore !== undefined ? `${report.recommendation} · risk ${Math.round(report.riskScore)}` : TONE_LABEL[tone]}</span>
        </button>;
      })}
    </div>
    <aside className="agent-detail">
      <p className="eyebrow">{pinned ? "PINNED" : "HOVER OR TAP A STEP"}</p>
      <AgentDetail node={selected} state={state} report={selected.role ? reports[selected.role] : undefined} stages={selected.stages.map(id => stages[id])} />
    </aside>
  </section>;
}
