import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { HcsEventTypeSchema, Sha256HexSchema } from "@/shared/schemas";

/** Hard limit for a single-chunk HCS message. Larger payloads are never chunked here. */
export const HCS_EVENT_MAX_BYTES = 1024;

const LogicalId = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9:._-]*$/, "Expected a compact logical identifier");

/**
 * Public HCS audit event, version 1. Only identifiers and digests are published:
 * private forecasts, salts, keys and personal data have no field here, and unknown
 * keys are rejected, so a caller cannot smuggle extra data into a public message.
 */
export const HcsEventV1Schema = z.object({
  schema: z.literal("aura.hcs.event"),
  version: z.literal(1),
  eventType: HcsEventTypeSchema,
  eventId: LogicalId,
  investigationId: LogicalId.optional(),
  predictionId: LogicalId.optional(),
  digest: Sha256HexSchema,
  agent: z.string().min(1).max(255).regex(/^[a-z0-9.-]+$/, "Expected a normalized public ENS name").optional(),
  refs: z.array(LogicalId).max(4).optional(),
}).strict();

export type HcsEventV1 = z.infer<typeof HcsEventV1Schema>;
export type HcsEventInput = Omit<HcsEventV1, "schema" | "version">;

export class HcsEventError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HcsEventError";
  }
}

/** Validate an event and serialize it as RFC 8785 canonical JSON, within one HCS chunk. */
export function encodeHcsEvent(input: HcsEventInput): { event: HcsEventV1; message: string; messageHash: string } {
  const parsed = HcsEventV1Schema.safeParse({ schema: "aura.hcs.event", version: 1, ...input });
  if (!parsed.success) throw new HcsEventError("Invalid HCS event");
  const message = canonicalizeJson(parsed.data);
  if (Buffer.byteLength(message, "utf8") > HCS_EVENT_MAX_BYTES) throw new HcsEventError("HCS event exceeds one chunk");
  return { event: parsed.data, message, messageHash: sha256Hex(message) };
}

/** Parse a mirror-observed message back into a v1 event; byte-exact canonical form is required. */
export function decodeHcsEvent(message: string): HcsEventV1 {
  let raw: unknown;
  try {
    raw = JSON.parse(message);
  } catch {
    throw new HcsEventError("HCS event is not JSON");
  }
  const parsed = HcsEventV1Schema.safeParse(raw);
  if (!parsed.success || canonicalizeJson(parsed.data) !== message) throw new HcsEventError("HCS event is not canonical v1");
  return parsed.data;
}
