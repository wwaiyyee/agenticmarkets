import { randomUUID } from "node:crypto";
import { InvestigationEventSchema, type InvestigationEvent } from "@/lib/investigation-telemetry";
export { InvestigationEventTypeSchema, InvestigationEventSchema } from "@/lib/investigation-telemetry";
export type { InvestigationEventType, InvestigationEvent } from "@/lib/investigation-telemetry";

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
