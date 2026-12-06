import "server-only";
import type { Collection, Document } from "mongodb";
import { COLLECTIONS, getCollection } from "./mongodb";
import { RunCostsSchema, type RunCosts } from "./trade-analysis-schema";

type Sources = { investigations: () => Promise<Collection<Document>>; auditEvents: () => Promise<Collection<Document>> };
const defaultSources: Sources = {
  investigations: () => getCollection(COLLECTIONS.investigations),
  auditEvents: () => getCollection(COLLECTIONS.auditEvents),
};

/**
 * Network fees AURA actually paid for this investigation's HCS records (the forecast commitment and
 * the final decision), summed from the verified fee the mirror node reported for each message.
 * The caller has already checked ownership. Only the public event ID of the forecast is read.
 */
export async function loadRunCosts(investigationId: string, sources: Sources = defaultSources): Promise<RunCosts> {
  const row = await (await sources.investigations()).findOne({ investigationId }, { projection: { "privateForecast.receipt.eventId": 1 } });
  const forecastEvent: unknown = row?.privateForecast?.receipt?.eventId;
  const eventIds = [`decision-finalized:${investigationId}`, ...(typeof forecastEvent === "string" ? [forecastEvent] : [])];
  const events = await (await sources.auditEvents()).find({ eventId: { $in: eventIds }, state: "VERIFIED" }, { projection: { chargedFeeTinybars: 1 } }).toArray();
  const fees = events.map(event => event.chargedFeeTinybars).filter((fee): fee is number | string => /^\d+$/.test(String(fee)));
  return RunCostsSchema.parse({ hcsMessages: fees.length, hcsFeeTinybars: fees.reduce((sum, fee) => sum + BigInt(fee), 0n).toString() });
}
