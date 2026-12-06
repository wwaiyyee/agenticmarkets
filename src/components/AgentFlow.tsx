"use client";
import { Icon, type IconName } from "./Icon";
import { StressSummary } from "./StressSummary";
import { useId, useState, type ReactNode } from "react";
import type { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import type { FlowStage } from "@/lib/investigation-progress";
import type { RequestStage } from "@/lib/request-stages";
import { agentReports, deriveRunView, ensProfile, etherscanAddress, etherscanBlock, formatAmount, forecastAnchor, hashscanAccount, hashscanTopic, hashscanTx, humanize, mirrorMessage, payerOf, shortHex, tokenInfo, tokenLink, toneOf, type AgentRole, type Report, type Tone } from "@/lib/run-view";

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
const ROW = 112, HEIGHT = ROW * 8;
const NODE_ICONS: Record<string, IconName> = { data: "search", market: "chart", security: "shield", liquidity: "layers", forecast: "lock", redteam: "shield", simulation: "chart", decision: "file", policy: "check", approval: "wallet", hcs: "file", swap: "swap", score: "chart" };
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

function Ext({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} target="_blank" rel="noopener noreferrer">{children} ↗</a>;
}
function Token({ id }: { id: string }) {
  const href = tokenLink(id), symbol = tokenInfo(id).symbol;
  return href ? <Ext href={href}>{symbol}</Ext> : <>{symbol}</>;
}
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="detail-section"><h4>{title}</h4>{children}</section>;
}
type Row = [label: string, value: React.ReactNode] | false | undefined | null;
function Rows({ rows }: { rows: Row[] }) {
  const shown = rows.filter((row): row is [string, React.ReactNode] => Boolean(row));
  return shown.length ? <dl className="agent-dl">{shown.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null;
}

function AgentDetail({ node, state, report, stages }: { node: NodeDef; state: State; report?: Report; stages: RequestStage[] }) {
  const analysis = state.result?.analysis, trade = state.result?.trade, continuation = state.continuation;
  const identity = node.role ? analysis?.reportIdentities?.[node.role] : undefined;
  const verified = identity?.status === "VERIFIED" ? identity.signedReport.report.identitySnapshot : undefined;
  const ens = node.role ? verified?.ensName ?? trade?.roster.find(agent => agent.role === node.role)?.ensName : undefined;
  const telemetry = state.telemetry ?? state.result?.telemetry;
  const tone = nodeTone(stages);
  const quote = trade?.quoteResult.status === "AVAILABLE" ? trade.quoteResult.quote : undefined;
  const forecast = forecastAnchor(state.progress?.commitment?.detail);
  const audit = continuation?.auditReceipt, receipt = continuation?.receipt;
  const challenges = telemetry?.redTeamChallenges ?? [];

  return <div className="agent-detail-body">
    <header className="detail-head">
      <div>
        <h3>{node.label}</h3>
        <p className="agent-meta">{ens ? <Ext href={ensProfile(ens)}>{ens}</Ext> : node.caption}</p>
      </div>
      <span className={`chip chip-${tone}`}>{TONE_LABEL[tone]}</span>
    </header>
    <ul className="timeline-stage-updates">{stages.map(stage => <li key={stage.id} data-status={stage.status}><strong>{stage.label} · {stage.status.replaceAll("_", " ")}</strong><p>{stage.detail}</p>{stage.updatedAt && <time dateTime={stage.updatedAt}>{new Date(stage.updatedAt).toLocaleString()}</time>}</li>)}</ul>

    {node.role && (report ? <>
      <div className="agent-verdict">
        <span className={`chip chip-${verdictTone(report.recommendation)}`}>{report.recommendation}</span>
        {report.riskScore !== undefined && <div className="risk"><span>Risk {Math.round(report.riskScore)}/100</span><div className="risk-bar"><i style={{ width: `${report.riskScore}%` }} className={report.riskScore >= 65 ? "high" : report.riskScore >= 30 ? "mid" : "low"} /></div></div>}
      </div>
      <Section title="Analysis"><p className="full-reasoning">{report.reasoning}</p><Rows rows={[["Report status", report.status], Boolean(report.method) && ["Method", report.method], report.confidence !== undefined && ["Confidence", `${report.confidence}/100`], Boolean(report.timestamp) && ["Reported at", report.timestamp]]} /></Section>
      {node.role === "redteam" && challenges.length > 0 && <Section title="Challenges"><ul className="agent-points">{challenges.map(challenge => <li key={challenge.challengeId}><span className={`chip chip-${challenge.resolutionStatus === "ADDRESSED" ? "done" : "waiting"}`}>{challenge.severity}</span> {humanize(challenge.description)}</li>)}</ul></Section>}
      {node.role === "simulation" && analysis?.stressResults && <Section title="Stress test"><Rows rows={[
        ["Passed", `${analysis.stressResults.passed} of ${analysis.stressResults.total}`],
        analysis.stressResults.validation && ["Scenario breaches", analysis.stressResults.validation.scenarioBreaches],
        analysis.stressResults.validation && ["Missing evidence", analysis.stressResults.validation.missingEvidence],
      ]} /></Section>}
      {report.evidence.length > 0 && <Section title="Evidence"><ul className="evidence-list">{report.evidence.map((item, index) => <li key={index}>
        <span>{String(item.value)}</span>
        <small>{item.source} · {item.observedAt}</small>{item.blockRef && <small>Block: {item.blockRef}</small>}{item.payloadDigest && <small>Digest: {item.payloadDigest}</small>}
      </li>)}</ul></Section>}
      {verified && <Section title="Identity proof"><Rows rows={[
        ["Signer", <Ext key="signer" href={etherscanAddress(verified.signingAddress)}>{shortHex(verified.signingAddress)}</Ext>],
        ["ENS read at", <Ext key="block" href={etherscanBlock(verified.resolvedAtBlock)}>block {verified.resolvedAtBlock}</Ext>],
      ]} /></Section>}
    </> : <p className="agent-meta">No report yet.</p>)}

    {node.id === "data" && quote && <Section title="Quote"><Rows rows={[
      ["You pay", <>{formatAmount(quote.amountIn, quote.tokenIn)?.replace(/ \S+$/, "")} <Token id={quote.tokenIn} /></>],
      ["Expected", <>{formatAmount(quote.expectedOut, quote.tokenOut)?.replace(/ \S+$/, "")} <Token id={quote.tokenOut} /></>],
      ["Minimum", formatAmount(quote.minOut, quote.tokenOut)],
      quote.priceImpactBps != null && ["Price impact", `${(quote.priceImpactBps / 100).toFixed(2)}%`],
      ["Route", quote.routeSummary],
      ["Valid until", time(quote.expiresAt)],
    ]} /></Section>}
    {node.id === "forecast" && <Section title="Forecast record">{forecast ? <><Rows rows={[
      ["HCS message", <Ext key="topic" href={hashscanTopic(forecast.topicId)}>#{forecast.sequence} on {forecast.topicId}</Ext>],
      ["Raw message", <Ext key="mirror" href={mirrorMessage(forecast.topicId, forecast.sequence)}>mirror node</Ext>],
    ]} /><p className="agent-meta">The forecast itself stays private until it is revealed after its window.</p></> : <p className="agent-meta">Not recorded yet.</p>}</Section>}
    {node.role && identity?.status === "FAILED" && <Section title="Identity verification failed"><p>{identity.reason}</p></Section>}
    {node.role && !identity && <p className="agent-meta">No verified report identity is recorded.</p>}
    {node.role === "simulation" && analysis?.stressResults && <StressSummary stress={analysis.stressResults} />}
    {node.id === "policy" && analysis && <>
      <div className="agent-verdict"><span className={`chip chip-${analysis.policy.analysisRecommendation === "LOW_RISK" ? "done" : analysis.policy.analysisRecommendation === "REJECT" ? "failed" : "waiting"}`}>{analysis.policy.analysisRecommendation ?? analysis.policy.decision}</span>{analysis.policy.score !== undefined && <span className="agent-meta">Weighted risk {Math.round(analysis.policy.score)}/100</span>}</div>
      {analysis.policy.reasons?.length ? <Section title="Why"><ul className="agent-points">{analysis.policy.reasons.map(reason => <li key={reason}>{humanize(reason)}</li>)}</ul></Section> : null}
    </>}
    {node.id === "policy" && analysis?.policy.executionBlockers?.length ? <Section title="Execution blockers"><ul>{analysis.policy.executionBlockers.map(reason => <li key={reason}>{reason}</li>)}</ul></Section> : null}
    {node.id === "approval" && state.review && <Rows rows={[["Your decision", state.review.decision === "APPROVE" ? "Approved" : "Declined"], ["At", time(state.review.reviewedAt)]]} />}
    {node.id === "hcs" && audit && <Section title="Decision record"><Rows rows={[
      ["Transaction", <Ext key="tx" href={hashscanTx("hedera-testnet", audit.transactionId)}>view on HashScan</Ext>],
      ["HCS message", <Ext key="topic" href={hashscanTopic(audit.topicId)}>#{audit.sequenceNumber} on {audit.topicId}</Ext>],
      ["Raw message", <Ext key="mirror" href={mirrorMessage(audit.topicId, audit.sequenceNumber)}>mirror node</Ext>],
      continuation?.decision && ["Recorded", `${continuation.decision.decision}${continuation.decision.policyVersion.includes("testnet-demo-override") ? " · demo override" : ""}`],
    ]} /></Section>}
    {node.id === "swap" && receipt && <Section title="Swap record"><Rows rows={[
      ["Result", <span key="status" className={`chip chip-${receipt.status === "CONFIRMED" ? "done" : receipt.status === "UNKNOWN" ? "waiting" : "failed"}`}>{receipt.status}{receipt.verified ? " · verified" : ""}</span>],
      quote && continuation?.status === "CONFIRMED" && ["Received", formatAmount(receipt.actualAmountOut, quote.tokenOut) ?? "Actual received amount unavailable"],
      ["Transaction", <Ext key="tx" href={hashscanTx(receipt.network, receipt.transactionRef)}>{receipt.network === "ethereum-sepolia" ? "view on Etherscan" : "view on HashScan"}</Ext>],
      Boolean(payerOf(receipt.transactionRef)) && ["Agent account", <Ext key="acct" href={hashscanAccount(payerOf(receipt.transactionRef)!)}>{payerOf(receipt.transactionRef)}</Ext>],
      Boolean(receipt.failureReason) && ["Reason", receipt.failureReason],
    ]} /></Section>}
    {node.id === "swap" && continuation?.reasons.length ? <Section title="Execution reasons"><ul>{continuation.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></Section> : null}
    {node.id === "score" && <p className="agent-meta">Evaluation runs independently after the committed observation window. Only recorded outcomes can be scored.</p>}
  </div>;
}

export function AgentFlow({ state, children }: { state: State; children?: ReactNode }) {
  const { stages } = deriveRunView(state);
  const reports = agentReports(state);
  const tones = Object.fromEntries(NODES.map(node => [node.id, nodeTone(node.stages.map(id => stages[id]))])) as Record<string, Tone>;
  const defaultId = NODES.find(node => tones[node.id] === "running")?.id ?? NODES.find(node => tones[node.id] === "waiting" || tones[node.id] === "failed")?.id ?? "decision";
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const selected = byId[hovered ?? pinned ?? defaultId];
  const detailId = useId();
  const challenges = (state.telemetry ?? state.result?.telemetry)?.redTeamChallenges?.filter(challenge => challenge.resolutionStatus !== "ADDRESSED").length ?? 0;

  return <><section className="agent-flow selected-stage-layout" aria-label="Agent flow">
    <aside className="agent-detail-panel" aria-label="Selected stage details" id={detailId} key={selected.id} tabIndex={0}>
      <AgentDetail node={selected} state={state} report={selected.role ? reports[selected.role] : undefined} stages={selected.stages.map(id => stages[id])} />
    </aside>
    <div className="workflow-column">
    <section className="workflow-blueprint" aria-label="Investigation blueprint">
      <header className="blueprint-heading"><div><h3>Investigation blueprint</h3><p>Select a stage to inspect its findings</p></div><span>Read-only workflow</span></header>
      <div className="blueprint-viewport" role="region" aria-label="Workflow canvas" tabIndex={0}>
      <div className="agent-graph blueprint-canvas" style={{ height: HEIGHT }} onMouseLeave={() => setHovered(null)}>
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
          style={{ left: `${node.x}%`, top: node.row * ROW + ROW / 2 }} aria-pressed={selected.id === node.id}
          aria-label={`${node.label}: ${TONE_LABEL[tone]}`} data-stage-node={node.id} data-tone={tone}
          aria-controls={detailId}
          onMouseEnter={() => setHovered(node.id)} onFocus={() => setHovered(node.id)} onBlur={() => setHovered(null)}
          onClick={() => setPinned(node.id)}>
          {EDGES.some(([, to]) => to === node.id) && <span className={`node-port node-port-in${EDGES.some(([from, to]) => to === node.id && byId[from].row === node.row) ? " node-port-left" : ""}`} aria-hidden="true" />}
          <span className="blueprint-node-heading"><span className="blueprint-node-icon"><Icon name={NODE_ICONS[node.id]} size={16} /></span><span className="node-title">{node.label}</span></span>
          <span className="node-caption">{report?.riskScore !== undefined ? `${report.recommendation} · risk ${Math.round(report.riskScore)}` : TONE_LABEL[tone]}</span>
          {node.id === "redteam" && challenges > 0 && <span className="node-badge" title="Unresolved challenges">{challenges}</span>}
          {EDGES.some(([from]) => from === node.id) && <span className={`node-port node-port-out${EDGES.some(([from, to]) => from === node.id && byId[to].row === node.row) ? " node-port-right" : ""}`} aria-hidden="true" />}
        </button>;
      })}
      </div>
      </div>
      <footer className="blueprint-footer"><span>{NODES.length} stage groups · {EDGES.length} links</span><span>Live state from the stored investigation</span></footer>
    </section>
    </div>
  </section>
    {children && <details className="full-technical-report"><summary>Full technical report</summary><div className="technical-report-content">{children}</div></details>}
  </>;
}
