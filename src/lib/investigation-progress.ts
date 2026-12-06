import { z } from "zod";

export const FLOW_STAGES = [
  { id: "discovery", label: "Resolve agent identities" },
  { id: "quote", label: "Fetch live DEX quote" },
  { id: "sources", label: "Collect provider evidence" },
  { id: "market", label: "Market agent" },
  { id: "security", label: "Security agent" },
  { id: "liquidity", label: "Liquidity agent" },
  { id: "merge", label: "Merge specialist findings" },
  { id: "sign", label: "Sign and verify reports" },
  { id: "human_review", label: "Unresolved evidence review" },
  { id: "commitment", label: "Sign and commit forecast" },
  { id: "redteam", label: "Red-team agent" },
  { id: "simulation", label: "Simulation agent" },
  { id: "decision", label: "Decision agent" },
  { id: "policy", label: "Deterministic policy" },
  { id: "review", label: "Your review and approval" },
  { id: "audit", label: "Record decision on HCS" },
  { id: "execution", label: "Guard, sign and verify swap" },
  { id: "evaluation", label: "Reveal, score and publish" },
] as const;
export const FlowStageSchema = z.enum(FLOW_STAGES.map(stage => stage.id));
export type FlowStage = z.infer<typeof FlowStageSchema>;
export const StageProgressSchema = z.object({
  status: z.enum(["RUNNING", "SUCCEEDED", "PARTIAL", "FAILED", "WAITING", "NOT_REQUESTED"]),
  updatedAt: z.string().datetime({ offset: true }),
  detail: z.string().min(1).max(600),
});
export type StageProgress = z.infer<typeof StageProgressSchema>;
export const InvestigationProgressSchema = z.partialRecord(FlowStageSchema, StageProgressSchema);
export type InvestigationProgress = z.infer<typeof InvestigationProgressSchema>;
export type ProgressReporter = (stage: FlowStage, progress: StageProgress) => Promise<void>;
