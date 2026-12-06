import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";

export const EvidenceSourceTypeSchema = z.enum([
  "VERIFIED_BLOCKCHAIN_DATA",
  "EXTERNAL_MARKET_DATA",
  "INDICATIVE_QUOTE",
  "EXECUTABLE_QUOTE",
  "MATHEMATICAL_CALCULATION",
  "AI_INTERPRETATION",
  "UNSUPPORTED_ASSUMPTION",
]);
export type EvidenceSourceType = z.infer<typeof EvidenceSourceTypeSchema>;

export const EvidenceFreshnessSchema = z.enum(["FRESH", "STALE", "EXPIRED", "UNKNOWN"]);
export const EvidenceVerificationSchema = z.enum(["VERIFIED", "UNVERIFIED", "MISSING", "FAILED"]);

export const EvidenceRecordSchema = z.object({
  evidenceId: z.string().min(1),
  source: z.string().min(1),
  sourceType: EvidenceSourceTypeSchema,
  network: z.enum(["hedera-testnet", "ethereum-sepolia"]),
  tokenAddresses: z.array(z.string().min(1)),
  retrievedAt: z.string().datetime({ offset: true }),
  observedAt: z.string().datetime({ offset: true }),
  blockReference: z.string().min(1).optional(),
  relevantData: z.record(z.string(), z.unknown()),
  units: z.string().min(1),
  freshnessStatus: EvidenceFreshnessSchema,
  verificationStatus: EvidenceVerificationSchema,
  contentHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();

export type EvidenceRecord = z.infer<typeof EvidenceRecordSchema>;

export function hashEvidenceData(data: Record<string, unknown>): string {
  return sha256Hex(canonicalizeJson(JSON.parse(JSON.stringify(data))));
}

export class EvidenceRegistry {
  private readonly records = new Map<string, EvidenceRecord>();

  constructor(initial: readonly EvidenceRecord[] = []) {
    for (const record of initial) {
      this.register(record);
    }
  }

  register(input: Omit<EvidenceRecord, "contentHash"> & { contentHash?: string }): EvidenceRecord {
    const record = EvidenceRecordSchema.parse({
      ...input,
      contentHash: input.contentHash ?? hashEvidenceData(input.relevantData),
    });
    this.records.set(record.evidenceId, record);
    return record;
  }

  has(evidenceId: string): boolean {
    return this.records.has(evidenceId);
  }

  get(evidenceId: string): EvidenceRecord | undefined {
    return this.records.get(evidenceId);
  }

  list(): EvidenceRecord[] {
    return [...this.records.values()];
  }

  /** Validates that every referenced evidenceId exists in the registry. */
  validateReferences(evidenceIds: readonly string[]): { valid: boolean; missingIds: string[] } {
    const missingIds = evidenceIds.filter(id => !this.records.has(id));
    return { valid: missingIds.length === 0, missingIds };
  }
}
