import type { DecisionAuditRecord } from "./guard";
import { decodeHcsEvent } from "./hedera/events";
import type { AuditEventRecord } from "./hedera/publisher";

/**
 * Convert a stored HCS outbox record into the audit evidence the execution guards check.
 * Only a mirror-VERIFIED record is reported as VERIFIED; the digest comes from the decoded
 * canonical public event, never from a separately stored field. Anything inconsistent is null.
 */
export function decisionAuditFromRecord(record: AuditEventRecord | null): DecisionAuditRecord | null {
  if (!record) return null;
  let event;
  try {
    event = decodeHcsEvent(record.message);
  } catch {
    return null;
  }
  if (event.eventId !== record.eventId || event.eventType !== record.eventType) return null;
  return {
    eventId: record.eventId,
    eventType: record.eventType,
    state: record.state === "VERIFIED" ? "VERIFIED" : "SUBMITTED",
    provenance: "LIVE",
    digest: event.digest,
  };
}
