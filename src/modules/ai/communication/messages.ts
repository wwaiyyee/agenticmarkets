import { randomUUID } from "node:crypto";
import { z } from "zod";

export const AgentActorSchema = z.enum([
  "supervisor",
  "market",
  "security",
  "liquidity",
  "redteam",
  "simulation",
  "decision",
]);
export type AgentActor = z.infer<typeof AgentActorSchema>;

export const AgentMessageTypeSchema = z.enum([
  "REQUEST",
  "RESPONSE",
  "FINDING",
  "WARNING",
  "CHALLENGE",
  "REVISION",
  "ACKNOWLEDGEMENT",
  "SUMMARY",
]);
export type AgentMessageType = z.infer<typeof AgentMessageTypeSchema>;

export const MessagePrioritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export type MessagePriority = z.infer<typeof MessagePrioritySchema>;

export const AgentMessageSchema = z.object({
  messageId: z.string().min(1),
  investigationId: z.string().min(1),
  fromAgent: AgentActorSchema,
  toAgent: AgentActorSchema,
  messageType: AgentMessageTypeSchema,
  content: z.string().min(1).max(2000),
  evidenceIds: z.array(z.string().min(1)).default([]),
  referencedReportIds: z.array(z.string().min(1)).default([]),
  requestedAction: z.string().min(1).max(300).optional(),
  respondingTo: z.string().min(1).optional(),
  priority: MessagePrioritySchema.default("MEDIUM"),
  createdAt: z.string().datetime({ offset: true }),
}).strict();

export type AgentMessage = z.infer<typeof AgentMessageSchema>;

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
