import { z } from "zod";
import { ApprovedTradeIntentSchema, AuditReceiptSchema, ExecutionReceiptSchema, PolicyDecisionSchema, Sha256HexSchema, UnsignedTransactionSchema, UtcIsoTimestampSchema } from "@/shared/schemas";

// feeTx: the wallet's swap-fee transaction on Hedera Testnet, required only when service fees are on.
export const ReviewInputSchema = z.object({ resultDigest: Sha256HexSchema, decision: z.enum(["APPROVE", "DECLINE"]), authorizeAudit: z.boolean(), authorizeExecution: z.boolean(), feeTx: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional() }).strict()
  .refine(value => value.decision === "APPROVE" || !value.authorizeExecution, "Declining cannot authorize execution");
export const UserReviewSchema = ReviewInputSchema.safeExtend({ reviewedAt: UtcIsoTimestampSchema });
export type UserReview = z.infer<typeof UserReviewSchema>;
export const ContinuationSchema = z.object({
  status: z.enum(["QUEUED", "RUNNING", "DECLINED", "REVIEWED", "INELIGIBLE", "PREPARED", "CONFIRMED", "FAILED", "UNKNOWN"]),
  updatedAt: UtcIsoTimestampSchema,
  reasons: z.array(z.string().min(1).max(600)).max(100),
  decision: PolicyDecisionSchema.optional(),
  auditReceipt: AuditReceiptSchema.optional(),
  intent: ApprovedTradeIntentSchema.optional(),
  transactions: z.array(UnsignedTransactionSchema).optional(),
  receipt: ExecutionReceiptSchema.optional(),
});
export type Continuation = z.infer<typeof ContinuationSchema>;
