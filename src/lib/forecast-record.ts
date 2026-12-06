import { z } from "zod";
import { AgentReportSchema, CommitmentReceiptSchema, SignedPredictionSchema } from "@/shared/schemas";
export const PrivateForecastSchema = z.object({
  originalReport: AgentReportSchema,
  signedPrediction: SignedPredictionSchema,
  receipt: CommitmentReceiptSchema.optional(),
  scheduleId: z.string().optional(),
});
export type PrivateForecast = z.infer<typeof PrivateForecastSchema>;
