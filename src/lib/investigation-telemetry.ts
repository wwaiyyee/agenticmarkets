import { z } from "zod";
import { GraphTopologySchema } from "./investigation-topology";
import { AnalysisResultSchema } from "./analysis-result-schema";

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

export const ChallengeSeveritySchema = z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]);
export const ChallengeResolutionStatusSchema = z.enum([
  "OPEN",
  "REINVESTIGATION_REQUESTED",
  "ADDRESSED",
  "UNRESOLVED",
  "DISMISSED",
]);

export const RedTeamChallengeSchema = z.object({
  challengeId: z.string().min(1),
  affectedReports: z.array(AgentActorSchema).min(1),
  severity: ChallengeSeveritySchema,
  description: z.string().min(1).max(1000),
  evidenceRefs: z.array(z.string().min(1)),
  requestedAction: z.string().min(1).max(500),
  targetAgent: z.enum(["market", "security", "liquidity", "simulation"]),
  resolutionStatus: ChallengeResolutionStatusSchema,
  resolutionNote: z.string().max(500).optional(),
}).strict();

export type RedTeamChallenge = z.infer<typeof RedTeamChallengeSchema>;

export const StructuredAgentReportSchema = z.object({
  reportId: z.string().min(1),
  investigationId: z.string().min(1),
  agentId: z.string().min(1),
  agentENSName: z.string().min(1).optional(),
  agentRole: z.enum(["market", "security", "liquidity", "redteam", "simulation", "decision"]),
  version: z.number().int().min(1),
  status: z.enum(["AVAILABLE", "PARTIAL", "UNAVAILABLE"]),
  summary: z.string().min(1),
  findings: z.array(z.string().min(1)),
  evidenceIds: z.array(z.string().min(1)),
  assumptions: z.array(z.string().min(1)),
  riskScore: z.number().min(0).max(100).optional(),
  confidence: z.number().min(0).max(100),
  recommendation: z.enum(["APPROVE", "REJECT", "INVESTIGATE"]),
  unresolvedIssues: z.array(z.string().min(1)),
  requestedFollowUp: z.array(z.string().min(1)),
  respondingToChallenges: z.array(z.string().min(1)),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
}).strict();

export type StructuredAgentReport = z.infer<typeof StructuredAgentReportSchema>;

export const InvestigationTelemetrySchema = z.object({
  topology: GraphTopologySchema.optional(),
  reports: z.partialRecord(z.enum(["market", "security", "liquidity", "redteam", "simulation", "decision"]), AnalysisResultSchema.shape.marketReport).optional(),
  events: z.array(InvestigationEventSchema).optional(),
  agentMessages: z.array(AgentMessageSchema).optional(),
  redTeamChallenges: z.array(RedTeamChallengeSchema).optional(),
  reportVersions: z.array(StructuredAgentReportSchema).optional(),
  reinvestigationRound: z.number().int().min(0).max(2).optional(),
});
export type InvestigationTelemetry = z.infer<typeof InvestigationTelemetrySchema>;
