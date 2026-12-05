import { z } from "zod";
import { ExecutionStateSchema, InvestigationStateSchema, NetworkSchema, PredictionStateSchema, UtcIsoTimestampSchema } from "@/shared/schemas";

// Public status projection only. Private reports, predictions and salts are never history fields.
export const InvestigationSummarySchema = z.object({
  investigationId: z.string().min(1).max(128),
  network: NetworkSchema,
  createdAt: UtcIsoTimestampSchema,
  investigationState: InvestigationStateSchema,
  executionState: ExecutionStateSchema,
  predictionState: PredictionStateSchema,
});
export const HistoryPageSchema = z.object({
  items: z.array(InvestigationSummarySchema).max(50),
  nextCursor: z.string().max(512).nullable(),
});
export type InvestigationSummary = z.infer<typeof InvestigationSummarySchema>;
export type HistoryPage = z.infer<typeof HistoryPageSchema>;
