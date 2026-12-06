"use client";

import React from "react";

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
}

type NodeStatus = "pending" | "active" | "completed" | "failed" | "reinvestigating";

const GRAPH_NODES: Array<{ id: string; label: string; group: string }> = [
  { id: "market", label: "Market Agent", group: "Specialists (Parallel)" },
  { id: "security", label: "Security Agent", group: "Specialists (Parallel)" },
  { id: "liquidity", label: "Liquidity Agent", group: "Specialists (Parallel)" },
  { id: "collaborate_agents", label: "Agent Collaboration", group: "Cross-Agent" },
  { id: "redteam", label: "Red-Team Agent", group: "Adversarial Review" },
  { id: "targeted_reinvestigation", label: "Reinvestigation", group: "Bounded Loop (≤2)" },
  { id: "simulation", label: "Simulation Agent", group: "Stress & Economics" },
  { id: "decision", label: "Decision Agent", group: "Synthesis" },
  { id: "policy", label: "Deterministic Policy", group: "Gate" },
];

function getNodeStatus(
  nodeId: string,
  props: LiveGraphVisualizerProps,
): NodeStatus {
  const { investigationState, completedStages, reports, events, reinvestigationRound } = props;
  const lastEventForNode = [...events].reverse().find(e => e.nodeId === nodeId || e.agentRole === nodeId);

  if (nodeId === "targeted_reinvestigation") {
    if (lastEventForNode?.type === "REINVESTIGATION_STARTED" && investigationState !== "COMPLETED") {
      return "reinvestigating";
    }
    return reinvestigationRound > 0 ? "completed" : "pending";
  }

  if (nodeId === "collaborate_agents") {
    if (events.some(e => e.nodeId === "collaborate_agents")) return "completed";
    if (completedStages.includes("market") && completedStages.includes("security") && completedStages.includes("liquidity") && investigationState !== "COMPLETED") {
      return "active";
    }
    return "pending";
  }

  const report = reports[nodeId];
  if (report?.status === "UNAVAILABLE") return "failed";
  if (completedStages.includes(nodeId)) return "completed";
  if (lastEventForNode?.type === "AGENT_STARTED" && investigationState !== "COMPLETED") return "active";
  if (investigationState === "INVESTIGATING" && ["market", "security", "liquidity"].includes(nodeId) && !report) {
    return "active";
  }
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
            Parallel specialists → Peer collaboration → Red-Team &amp; bounded reinvestigation (round {props.reinvestigationRound}/2) → Simulation → Decision → Policy
          </p>
        </div>
        {props.finalReportHash && (
          <span className="rounded bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-300">
            Report Hash: {props.finalReportHash.slice(0, 12)}…
          </span>
        )}
      </div>

      {/* Graph Nodes Grid */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {GRAPH_NODES.map(node => {
          const status = getNodeStatus(node.id, props);
          return (
            <div
              key={node.id}
              className={`rounded-lg border px-3 py-2 text-xs transition-colors ${statusBadgeClass(status)}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">{node.label}</span>
                <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                  {status}
                </span>
              </div>
              <div className="mt-1 text-[10px] opacity-75">{node.group}</div>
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
              {props.events.slice(-8).map(ev => (
                <div key={ev.eventId} className="flex items-start justify-between gap-2 border-b border-zinc-800/70 pb-1 text-[11px] text-zinc-400">
                  <span>
                    <strong className="text-zinc-300">{ev.type}</strong>: {ev.summary}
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
