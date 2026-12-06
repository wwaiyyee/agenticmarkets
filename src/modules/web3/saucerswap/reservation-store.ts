import "server-only";
import { MongoServerError, type Collection } from "mongodb";
import { canonicalizeJson } from "@/shared/canonical";
import { parseSwapReservation, type SwapReservation } from "./receipt";

const kind = "SAUCERSWAP_RESERVATION_V1" as const;
export type ExecutionReservationRecord = {
  kind: typeof kind;
  network: "hedera-testnet";
  intentId: string;
  executionId: string;
  transactionRef: string;
  reservation: SwapReservation;
};

/** One immutable reservation per intent. Only a newly acknowledged insert wins the claim. */
export function createMongoSwapReservationStore(collection: Collection<ExecutionReservationRecord>) {
  async function load(intentId: string) {
    const row = await collection.findOne({ intentId, kind, network: "hedera-testnet" }, {
      readPreference: "primary", readConcern: { level: "majority" },
    });
    if (!row) return null;
    const saved = parseSwapReservation(row.reservation);
    if (saved.intent.intentId !== intentId || row.executionId !== saved.executionId ||
        row.transactionRef !== saved.transactionId) throw new Error("Stored reservation identifiers disagree");
    return saved;
  }

  async function reserve(input: SwapReservation) {
    const saved = parseSwapReservation(input);
    const record: ExecutionReservationRecord = { kind, network: "hedera-testnet", intentId: saved.intent.intentId,
      executionId: saved.executionId, transactionRef: saved.transactionId, reservation: saved };
    try {
      const result = await collection.insertOne(record, { writeConcern: { w: "majority", j: true } });
      if (!result.acknowledged) throw new Error("Reservation acknowledgement unavailable");
      return "RESERVED" as const;
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
      const original = await load(record.intentId);
      if (!original || canonicalizeJson(saved) !== canonicalizeJson(original)) throw new Error("Conflicting swap reservation");
      return "ALREADY_RESERVED" as const;
    }
  }
  return { load, reserve };
}
