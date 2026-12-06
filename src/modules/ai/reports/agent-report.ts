import { z } from "zod";
import { AgentActorSchema } from "../communication/messages";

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
