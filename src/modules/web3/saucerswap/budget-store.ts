import "server-only";
import { MongoServerError, type Collection } from "mongodb";

const kind = "AGENT_DAILY_BUDGET_V1" as const;

export type BudgetReservation = { intentId: string; amountTinybars: number; reservedAt: Date };

/**
 * One document per trading account per UTC day in the shared `executions` collection. The
 * synthetic executionId/intentId (`budget:<account>:<day>`) satisfies that collection's unique
 * indexes without colliding with real intents.
 */
export type DailyBudgetRecord = {
  kind: typeof kind;
  network: "hedera-testnet";
  executionId: string;
  intentId: string;
  account: string;
  day: string;
  reservedTinybars: number;
  reservations: BudgetReservation[];
  createdAt: Date;
  expiresAt: Date;
};

export type BudgetResult = "RESERVED" | "ALREADY_RESERVED" | "EXCEEDED";

export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function safeNumber(value: bigint, name: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${name} is outside the safe integer range`);
  return Number(value);
}

/**
 * Atomic fee-inclusive daily budget for the autonomous lane. A reservation is added only by a
 * single conditional update that also checks the remaining room, so concurrent requests cannot
 * overspend. Reservations are never released: a failed swap still pays its network fee, and
 * keeping the worst case is the conservative choice for a testnet safeguard.
 */
export function createMongoDailyBudgetStore(collection: Collection<DailyBudgetRecord>) {
  async function reserve(params: { account: string; intentId: string; amountTinybars: bigint; limitTinybars: bigint; now: Date }): Promise<BudgetResult> {
    const amount = safeNumber(params.amountTinybars, "Budget amount");
    const limit = safeNumber(params.limitTinybars, "Budget limit");
    if (amount <= 0 || amount > limit) return "EXCEEDED";
    const day = utcDay(params.now);
    const key = `budget:${params.account}:${day}`;
    const write = { writeConcern: { w: "majority" as const, j: true } };

    try {
      await collection.insertOne({
        kind, network: "hedera-testnet", executionId: key, intentId: key, account: params.account, day,
        reservedTinybars: 0, reservations: [], createdAt: params.now, expiresAt: new Date(`${day}T23:59:59.999Z`),
      }, write);
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
    }

    const result = await collection.updateOne(
      { executionId: key, kind, "reservations.intentId": { $ne: params.intentId }, reservedTinybars: { $lte: limit - amount } },
      { $inc: { reservedTinybars: amount }, $push: { reservations: { intentId: params.intentId, amountTinybars: amount, reservedAt: params.now } } },
      write,
    );
    if (result.modifiedCount === 1) return "RESERVED";

    const current = await collection.findOne({ executionId: key, kind }, { readPreference: "primary", readConcern: { level: "majority" } });
    if (!current) throw new Error("Daily budget record unavailable");
    const existing = current.reservations.find(r => r.intentId === params.intentId);
    if (existing) {
      if (existing.amountTinybars !== amount) throw new Error("Conflicting budget reservation for this intent");
      return "ALREADY_RESERVED";
    }
    return "EXCEEDED";
  }

  async function spent(account: string, now: Date): Promise<bigint> {
    const row = await collection.findOne({ executionId: `budget:${account}:${utcDay(now)}`, kind });
    return BigInt(row?.reservedTinybars ?? 0);
  }

  return { reserve, spent };
}

export type DailyBudgetStore = ReturnType<typeof createMongoDailyBudgetStore>;
