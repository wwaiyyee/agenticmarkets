import { randomUUID } from "node:crypto";
import { AgentMessageSchema, type AgentMessage, type AgentActor, type MessagePriority } from "@/lib/investigation-telemetry";
export { AgentActorSchema, AgentMessageTypeSchema, MessagePrioritySchema, AgentMessageSchema } from "@/lib/investigation-telemetry";
export type { AgentActor, AgentMessageType, MessagePriority, AgentMessage } from "@/lib/investigation-telemetry";

/** Allowlisted peer communication routes enforced by the deterministic supervisor. */
export const ALLOWED_AGENT_ROUTES: Record<AgentActor, readonly AgentActor[]> = {
  supervisor: ["market", "security", "liquidity", "redteam", "simulation", "decision"],
  market: ["liquidity", "simulation", "redteam", "decision", "supervisor"],
  security: ["liquidity", "market", "redteam", "decision", "supervisor"],
  liquidity: ["market", "security", "simulation", "redteam", "decision", "supervisor"],
  redteam: ["market", "security", "liquidity", "simulation", "decision", "supervisor"],
  simulation: ["redteam", "decision", "supervisor"],
  decision: ["supervisor"],
};

export function validateMessageRoute(fromAgent: AgentActor, toAgent: AgentActor): boolean {
  if (fromAgent === toAgent) return false;
  return ALLOWED_AGENT_ROUTES[fromAgent].includes(toAgent);
}

export function createAgentMessage(
  params: Omit<AgentMessage, "messageId" | "createdAt" | "evidenceIds" | "referencedReportIds" | "priority"> & {
    messageId?: string;
    createdAt?: string;
    evidenceIds?: string[];
    referencedReportIds?: string[];
    priority?: MessagePriority;
  },
): AgentMessage {
  if (!validateMessageRoute(params.fromAgent, params.toAgent)) {
    throw new Error(`Disallowed agent message route: ${params.fromAgent} -> ${params.toAgent}`);
  }
  return AgentMessageSchema.parse({
    ...params,
    messageId: params.messageId ?? randomUUID(),
    evidenceIds: params.evidenceIds ?? [],
    referencedReportIds: params.referencedReportIds ?? [],
    priority: params.priority ?? "MEDIUM",
    createdAt: params.createdAt ?? new Date().toISOString(),
  });
}

export function filterMessagesForAgent(messages: readonly AgentMessage[], agent: AgentActor): AgentMessage[] {
  return messages.filter(m => m.toAgent === agent);
}
