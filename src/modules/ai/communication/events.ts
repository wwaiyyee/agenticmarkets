import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AgentActorSchema } from "./messages";

export const InvestigationEventTypeSchema = z.enum([
  "INVESTIGATION_STARTED",
  "AGENT_STARTED",
  "AGENT_MESSAGE",
  "TOOL_STARTED",
  "TOOL_COMPLETED",
  "EVIDENCE_COLLECTED",
  "REPORT_GENERATED",
  "CHALLENGE_CREATED",
  "REINVESTIGATION_STARTED",
  "REPORT_REVISED",
  "SIMULATION_COMPLETED",
  "POLICY_EVALUATED",
  "HUMAN_REVIEW_REQUIRED",
  "REPORT_VERIFIED",
  "INVESTIGATION_COMPLETED",
  "INVESTIGATION_FAILED",
]);

export type InvestigationEventType = z.infer<typeof InvestigationEventTypeSchema>;

export const InvestigationEventSchema = z.object({
  eventId: z.string().min(1),
  investigationId: z.string().min(1),
  type: InvestigationEventTypeSchema,
  nodeId: z.string().min(1).optional(),
  agentRole: AgentActorSchema.optional(),
  summary: z.string().min(1).max(500),
  metadata: z.record(z.string(), z.unknown()).optional(),
  timestamp: z.string().datetime({ offset: true }),
}).strict();

export type InvestigationEvent = z.infer<typeof InvestigationEventSchema>;

export type InvestigationEventListener = (event: InvestigationEvent) => void | Promise<void>;

export function createInvestigationEvent(
  params: Omit<InvestigationEvent, "eventId" | "timestamp"> & {
    eventId?: string;
    timestamp?: string;
  },
): InvestigationEvent {
  return InvestigationEventSchema.parse({
    ...params,
    eventId: params.eventId ?? randomUUID(),
    timestamp: params.timestamp ?? new Date().toISOString(),
  });
}
