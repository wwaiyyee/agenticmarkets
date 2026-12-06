"use client";

import React from "react";
import type { GraphTopology } from "@/lib/investigation-topology";

export interface LiveAgentMessage {
  messageId: string;
  fromAgent: string;
  toAgent: string;
  messageType: string;
  content: string;
  priority: string;
  createdAt: string;
}

export interface LiveChallenge {
  challengeId: string;
  severity: string;
  targetAgent: string;
  description: string;
  resolutionStatus: string;
  resolutionNote?: string;
}

export interface LiveGraphEvent {
  eventId: string;
  type: string;
  nodeId?: string;
  agentRole?: string;
  summary: string;
  timestamp: string;
}

interface LiveGraphVisualizerProps {
  investigationState: string;
  completedStages: string[];
  reports: Record<string, { status?: string; riskScore?: number; recommendation?: string } | undefined>;
  events: LiveGraphEvent[];
  agentMessages: LiveAgentMessage[];
  redTeamChallenges: LiveChallenge[];
  reinvestigationRound: number;
  finalReportHash?: string;
  topology?: GraphTopology;
  progress?: Record<string, { status: string; detail: string; updatedAt: string }>;

}

type NodeStatus = "pending" | "active" | "completed" | "failed" | "reinvestigating" | "waiting" | "partial" | "skipped";

const GRAPH_NODES: Array<{ id: string; label: string; group: string }> = [
  { id: "discover_ens", label: "Discover ENS Agents", group: "Identity" },
  { id: "quote", label: "Fetch Bound Trade Quote", group: "Exact trade terms" },
  { id: "snapshot", label: "Collect Market Snapshot", group: "Provider evidence" },
  { id: "market", label: "Market Agent", group: "Specialists (Parallel)" },
  { id: "security", label: "Security Agent", group: "Specialists (Parallel)" },
  { id: "liquidity", label: "Liquidity Agent", group: "Specialists (Parallel)" },
  { id: "merge_commit", label: "Merge Findings", group: "Specialist join" },
  { id: "sign_reports", label: "Sign Agent Reports", group: "ENS attribution" },
  { id: "commit_prediction", label: "Commit Prediction to HCS", group: "Immutable forecast" },
  { id: "collaborate_agents", label: "Agent Collaboration", group: "Cross-Agent" },
  { id: "redteam", label: "Red-Team Agent", group: "Adversarial Review" },
  { id: "targeted_reinvestigation", label: "Reinvestigation", group: "Bounded Loop (≤2)" },
  { id: "human_review", label: "Human Review", group: "Unresolved evidence" },
  { id: "simulation", label: "Simulation Agent", group: "Stress & Economics" },
  { id: "decision", label: "Decision Agent", group: "Synthesis" },
  { id: "evaluate_policy", label: "Deterministic Policy", group: "Gate" },
  { id: "record_final_decision", label: "Record Final Decision", group: "Local persistence" },
  { id: "audit", label: "Verify HCS Decision Proof", group: "Execution prerequisite" },
  { id: "return_report", label: "Return Investigation Report", group: "User review" },
];

function getNodeStatus(
  nodeId: string,
  props: LiveGraphVisualizerProps,
): NodeStatus {
  const { completedStages, reports, events } = props;
  if (["simulation", "decision"].includes(nodeId) && events.some(event => event.type === "HUMAN_REVIEW_REQUIRED") && !completedStages.includes(nodeId)) return "skipped";
  if (nodeId === "__start__" && events.some(event => event.type === "AGENT_STARTED")) return "completed";
  if (nodeId === "targeted_reinvestigation") {
    const retryIndex = events.findLastIndex(event => event.type === "REINVESTIGATION_STARTED");
    if (retryIndex >= 0) {
      if (props.investigationState === "ERROR") return "failed";
      return props.investigationState === "COMPLETED" || events.slice(retryIndex + 1).some(event => event.nodeId === "redteam" && event.type === "AGENT_STARTED") ? "completed" : "reinvestigating";
    }
  }
  if (nodeId === "__end__" && props.investigationState === "COMPLETED") return "completed";
  const aliases: Record<string, string> = { discover_ens: props.progress?.discovery ? "discovery" : "discover_ens", snapshot: props.progress?.sources ? "sources" : "snapshot", merge_commit: "merge", sign_reports: "sign", commit_prediction: "commitment", evaluate_policy: "policy", return_report: "complete" };
  const progress = props.progress?.[aliases[nodeId] ?? nodeId];
  if (progress) {
    const statuses: Record<string, NodeStatus> = { RUNNING: "active", SUCCEEDED: "completed", PARTIAL: "partial", FAILED: "failed", WAITING: "waiting", NOT_REQUESTED: "pending" };
    if (progress.status === "RUNNING" && props.investigationState === "ERROR") return "failed";
    return statuses[progress.status] ?? "pending";
  }
  const lastEventForNode = [...events].reverse().find(e => e.nodeId === nodeId);
  if (lastEventForNode?.type === "HUMAN_REVIEW_REQUIRED") return "waiting";
  if (lastEventForNode?.type === "REPORT_VERIFIED") return "partial";
  if (lastEventForNode?.type === "EVIDENCE_COLLECTED" && nodeId === "commit_prediction") return "waiting";
  if (lastEventForNode?.type === "AGENT_STARTED") return "active";
  if (lastEventForNode && nodeId !== "targeted_reinvestigation") return "completed";

  const report = reports[nodeId];
  if (report?.status === "UNAVAILABLE") return "failed";
  if (completedStages.includes(nodeId)) return "completed";

  return "pending";
}

function statusBadgeClass(status: NodeStatus): string {
  switch (status) {
    case "completed":
      return "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
    case "active":
      return "border-sky-400/60 bg-sky-500/15 text-sky-200 animate-pulse";
    case "reinvestigating":
      return "border-amber-400/60 bg-amber-500/15 text-amber-200 animate-pulse";
    case "waiting":
    case "partial":
    case "failed":
      return "border-rose-500/50 bg-rose-500/10 text-rose-300";
    default:
      return "border-zinc-700 bg-zinc-900/60 text-zinc-400";
  }
}

export function LiveGraphVisualizer(props: LiveGraphVisualizerProps) {
  return (
    <div className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">Live LangGraph Execution Topology</h3>
          <p className="text-xs text-zinc-400">
            ENS discovery → Snapshot → Parallel specialists → Merge → Sign → HCS commitment → Peer collaboration → Red-Team &amp; bounded reinvestigation (round {props.reinvestigationRound}/2) → Simulation or Human Review → Decision → Policy → Record → Report
          </p>
        </div>
        {props.finalReportHash && (
          <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300">
            Report Hash: {props.finalReportHash.slice(0, 12)}…
          </span>
        )}
      </div>

      {props.topology ? <ActualTopology topology={props.topology} props={props} /> : <p className="text-xs text-zinc-400">The compiled LangGraph topology will appear after it is persisted.</p>}
      {/* Persisted stage details */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {GRAPH_NODES.map(node => {
          const status = getNodeStatus(node.id, props);
          return (
            <div
              key={node.id}
              role="group" aria-label={node.label}
              className={`rounded-lg border px-3 py-2 text-xs transition-colors ${statusBadgeClass(status)}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{node.label}</span>
                <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                  {status}
                </span>
              </div>
              <div className="mt-1 text-[10px] opacity-75">{node.group}</div>
              {(() => {
                const aliases: Record<string, string> = { discover_ens: props.progress?.discovery ? "discovery" : "discover_ens", snapshot: props.progress?.sources ? "sources" : "snapshot", merge_commit: "merge", sign_reports: "sign", commit_prediction: "commitment", evaluate_policy: "policy", return_report: "complete" };
                const progress = props.progress?.[aliases[node.id] ?? node.id];
                return progress ? <><p className="mt-2">{progress.detail}</p><time className="block mt-1" dateTime={progress.updatedAt}>{progress.updatedAt}</time></> : <p className="mt-2">No persisted stage update.</p>;
              })()}
            </div>
          );
        })}
      </div>

      {/* Agent-to-Agent Communication */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-300">
            Agent-to-Agent Messages ({props.agentMessages.length})
          </h4>
          {props.agentMessages.length === 0 ? (
            <p className="text-xs text-zinc-500">No peer messages recorded yet.</p>
          ) : (
            <ul className="max-h-56 space-y-2 overflow-y-auto text-xs">
              {props.agentMessages.map(msg => (
                <li key={msg.messageId} className="rounded border border-zinc-800 bg-zinc-950/80 p-2">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="font-medium text-sky-300">
                      {msg.fromAgent} → {msg.toAgent}
                    </span>
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {msg.messageType} · {msg.priority}
                    </span>
                  </div>
                  <p className="mt-1 text-zinc-200">{msg.content}</p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Red-Team Challenges & Graph Events */}
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-3">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-300">
            Red-Team Challenges ({props.redTeamChallenges.length}) &amp; Events ({props.events.length})
          </h4>
          {props.redTeamChallenges.length === 0 && props.events.length === 0 ? (
            <p className="text-xs text-zinc-500">Waiting for adversarial review and graph events.</p>
          ) : (
            <div className="max-h-56 space-y-2 overflow-y-auto text-xs">
              {props.redTeamChallenges.map(ch => (
                <div key={ch.challengeId} className="rounded border border-amber-500/30 bg-amber-950/20 p-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-medium text-amber-300">
                      Target: {ch.targetAgent} ({ch.severity})
                    </span>
                    <span className="rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-amber-200">
                      {ch.resolutionStatus}
                    </span>
                  </div>
                  <p className="mt-1 text-zinc-200">{ch.description}</p>
                  {ch.resolutionNote && (
                    <p className="mt-1 text-[11px] text-zinc-400">{ch.resolutionNote}</p>
                  )}
                </div>
              ))}
              {props.events.map(ev => (
                <div key={ev.eventId} className="flex items-start justify-between gap-2 border-b border-zinc-800/70 pb-1 text-[11px] text-zinc-400">
                  <span>
                    <time dateTime={ev.timestamp}>{ev.timestamp}</time> · <strong className="text-zinc-300">{ev.type}</strong>: {ev.summary}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


const POSITIONS: Record<string, [number, number]> = {
  __start__: [500, 40], market: [170, 140], security: [500, 140], liquidity: [830, 140],
  merge_commit: [500, 250], sign_reports: [500, 360], commit_prediction: [500, 470],
  collaborate_agents: [500, 580], redteam: [500, 690], targeted_reinvestigation: [850, 580],
  human_review: [850, 900], simulation: [500, 800], decision: [500, 910],
  evaluate_policy: [500, 1020], record_final_decision: [500, 1130], return_report: [500, 1240], __end__: [500, 1350],
};
function ActualTopology({ topology, props }: { topology: GraphTopology; props: LiveGraphVisualizerProps }) {
  const labels = new Map(GRAPH_NODES.map(node => [node.id, node.label]));
  return <details open className="rounded-lg border border-zinc-700 p-3"><summary>Compiled LangGraph: actual nodes and conditional edges</summary>
    <p className="my-2 text-xs text-zinc-400">Dashed edges are conditional. Discovery and provider collection precede this graph. Node colors reflect stored stage updates; missing HCS proof remains waiting.</p>
    <svg viewBox="0 0 1050 1400" role="img" aria-label="Actual LangGraph investigation topology" className="w-full">
      <defs><marker id="graph-arrow" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="#94a3b8" /></marker></defs>
      {topology.edges.map((edge, index) => {
        const from = POSITIONS[edge.source], to = POSITIONS[edge.target];
        if (!from || !to) return null;
        const path = to[1] < from[1] ? `M ${from[0]+120} ${from[1]} C 1030 ${from[1]}, 1030 ${to[1]}, ${to[0]+120} ${to[1]}` : `M ${from[0]} ${from[1]+25} L ${to[0]} ${to[1]-25}`;
        return <path key={index} d={path} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray={edge.conditional ? "6 5" : undefined} markerEnd="url(#graph-arrow)" />;
      })}
      {topology.nodes.map(id => {
        const position = POSITIONS[id];
        if (!position) return null;
        const status = getNodeStatus(id, props);
        const colors: Record<NodeStatus, string> = { pending: "#27272a", active: "#075985", completed: "#065f46", failed: "#881337", reinvestigating: "#92400e", waiting: "#78350f", partial: "#78350f", skipped: "#3f3f46" };
        return <g key={id} transform={`translate(${position[0]},${position[1]})`}><title>{id}: {status}</title><rect x="-140" y="-25" width="280" height="50" rx="10" fill={colors[status]} stroke="#a1a1aa" /><text textAnchor="middle" y="-3" fill="white" fontSize="15">{labels.get(id) ?? id.replaceAll("_", " ")}</text><text textAnchor="middle" y="16" fill="#e4e4e7" fontSize="12">{status}</text></g>;
      })}
    </svg>
    <details><summary>LangGraph Mermaid source</summary><pre className="overflow-auto whitespace-pre-wrap text-xs">{topology.mermaid}</pre></details>
  </details>;
}
