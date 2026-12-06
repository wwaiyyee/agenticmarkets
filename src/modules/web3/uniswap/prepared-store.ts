import "server-only";
import { MongoServerError, type Collection } from "mongodb";
import { canonicalizeJson } from "@/shared/canonical";
import { ApprovedTradeIntentSchema, UnsignedTransactionSchema } from "@/shared/schemas";
import type { ApprovedTradeIntent, UnsignedTransaction } from "@/shared/types";

const kind = "UNISWAP_PREPARED_V1" as const;

/** Prepared user-signed swap, kept in the shared `executions` collection (unique intentId/executionId). */
export type PreparedSwapRecord = {
  kind: typeof kind;
  network: "ethereum-sepolia";
  intentId: string;
  executionId: string;
  intent: ApprovedTradeIntent;
  transaction: UnsignedTransaction;
  createdAt: Date;
  expiresAt: Date;
};

export type PreparedSwap = Pick<PreparedSwapRecord, "executionId" | "intent" | "transaction">;

function validate(input: PreparedSwap): PreparedSwap {
  const intent = ApprovedTradeIntentSchema.parse(input.intent);
  const transaction = UnsignedTransactionSchema.parse(input.transaction);
  if (intent.network !== "ethereum-sepolia" || transaction.intentId !== intent.intentId || transaction.network !== intent.network ||
      transaction.from.toLowerCase() !== intent.actor.toLowerCase() || !input.executionId) {
    throw new Error("Prepared swap does not belong to its intent");
  }
  return { executionId: input.executionId, intent, transaction };
}

/**
 * One immutable prepared transaction per intent. A repeated prepare returns the stored
 * transaction instead of new calldata, and receipt verification compares the signed calldata
 * with it exactly.
 */
export function createMongoPreparedSwapStore(collection: Collection<PreparedSwapRecord>, clock: () => Date = () => new Date()) {
  async function load(intentId: string): Promise<PreparedSwap | null> {
    const row = await collection.findOne({ intentId, kind, network: "ethereum-sepolia" }, { readPreference: "primary", readConcern: { level: "majority" } });
    if (!row) return null;
    const saved = validate(row);
    if (saved.intent.intentId !== intentId) throw new Error("Stored prepared swap identifiers disagree");
    return saved;
  }

  /** Store once; on a race or repeat, return the original if it is for the identical intent. */
  async function save(input: PreparedSwap): Promise<PreparedSwap> {
    const prepared = validate(input);
    try {
      await collection.insertOne({
        kind, network: "ethereum-sepolia", intentId: prepared.intent.intentId, executionId: prepared.executionId,
        intent: prepared.intent, transaction: prepared.transaction, createdAt: clock(), expiresAt: new Date(prepared.intent.expiresAt),
      }, { writeConcern: { w: "majority", j: true } });
      return prepared;
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
      const original = await load(prepared.intent.intentId);
      if (!original || canonicalizeJson(original.intent) !== canonicalizeJson(prepared.intent)) throw new Error("Conflicting prepared swap for this intent");
      return original;
    }
  }

  return { load, save };
}

export type PreparedSwapStore = ReturnType<typeof createMongoPreparedSwapStore>;
