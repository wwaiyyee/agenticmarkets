import { describe, expect, it, vi } from "vitest";
import { MongoServerError, type Collection } from "mongodb";
import { createMongoDailyBudgetStore, utcDay, type DailyBudgetRecord } from "@/modules/web3/saucerswap/budget-store";

type Filter = { executionId: string; "reservations.intentId"?: { $ne: string }; reservedTinybars?: { $lte: number } };
type Update = { $inc: { reservedTinybars: number }; $push: { reservations: DailyBudgetRecord["reservations"][number] } };

/** Applies the exact conditional update atomically, like a single-document MongoDB write. */
function memory() {
  const rows = new Map<string, DailyBudgetRecord>();
  const col = {
    insertOne: vi.fn<(doc: DailyBudgetRecord, options?: unknown) => Promise<{ acknowledged: boolean }>>(async doc => {
      if (rows.has(doc.executionId)) throw new MongoServerError({ message: "E11000 duplicate key", code: 11000 });
      rows.set(doc.executionId, structuredClone(doc));
      return { acknowledged: true };
    }),
    updateOne: vi.fn<(filter: Filter, update: Update, options?: unknown) => Promise<{ modifiedCount: number }>>(async (filter, update) => {
      const row = rows.get(filter.executionId);
      if (!row || row.reservations.some(r => r.intentId === filter["reservations.intentId"]?.$ne) ||
          row.reservedTinybars > (filter.reservedTinybars?.$lte ?? Infinity)) return { modifiedCount: 0 };
      row.reservedTinybars += update.$inc.reservedTinybars;
      row.reservations.push(update.$push.reservations);
      return { modifiedCount: 1 };
    }),
    findOne: vi.fn(async (filter: { executionId: string }) => structuredClone(rows.get(filter.executionId) ?? null)),
  };
  return { rows, col, store: createMongoDailyBudgetStore(col as unknown as Collection<DailyBudgetRecord>) };
}

const NOW = new Date("2026-12-06T03:00:00.000Z");
const base = { account: "0.0.11755482", limitTinybars: 2_000_000_000n, now: NOW };

describe("atomic daily budget", () => {
  it("reserves fee-inclusive amounts until the daily limit is reached", async () => {
    const { store } = memory();
    expect(await store.reserve({ ...base, intentId: "i-1", amountTinybars: 700_000_000n })).toBe("RESERVED");
    expect(await store.reserve({ ...base, intentId: "i-2", amountTinybars: 700_000_000n })).toBe("RESERVED");
    expect(await store.reserve({ ...base, intentId: "i-3", amountTinybars: 700_000_000n })).toBe("EXCEEDED");
    expect(await store.reserve({ ...base, intentId: "i-4", amountTinybars: 600_000_000n })).toBe("RESERVED");
    expect(await store.spent(base.account, NOW)).toBe(2_000_000_000n);
  });

  it("is idempotent per intent and rejects a changed amount for the same intent", async () => {
    const { store } = memory();
    expect(await store.reserve({ ...base, intentId: "i-1", amountTinybars: 500_000_000n })).toBe("RESERVED");
    expect(await store.reserve({ ...base, intentId: "i-1", amountTinybars: 500_000_000n })).toBe("ALREADY_RESERVED");
    await expect(store.reserve({ ...base, intentId: "i-1", amountTinybars: 600_000_000n })).rejects.toThrow("Conflicting");
    expect(await store.spent(base.account, NOW)).toBe(500_000_000n);
  });

  it("lets only the requests that fit win under concurrency", async () => {
    const { store } = memory();
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => store.reserve({ ...base, intentId: `i-${i}`, amountTinybars: 500_000_000n })));
    expect(results.filter(r => r === "RESERVED")).toHaveLength(4);
    expect(results.filter(r => r === "EXCEEDED")).toHaveLength(6);
    expect(await store.spent(base.account, NOW)).toBe(2_000_000_000n);
  });

  it("keeps separate budgets per UTC day and per account", async () => {
    const { store, rows } = memory();
    await store.reserve({ ...base, intentId: "i-1", amountTinybars: 2_000_000_000n });
    const tomorrow = new Date("2026-12-07T00:00:00.000Z");
    expect(await store.reserve({ ...base, intentId: "i-2", amountTinybars: 2_000_000_000n, now: tomorrow })).toBe("RESERVED");
    expect(await store.reserve({ ...base, account: "0.0.999", intentId: "i-3", amountTinybars: 2_000_000_000n })).toBe("RESERVED");
    expect([...rows.keys()].sort()).toEqual(["budget:0.0.11755482:2026-12-06", "budget:0.0.11755482:2026-12-07", "budget:0.0.999:2026-12-06"]);
    expect(utcDay(new Date("2026-12-06T23:59:59.999Z"))).toBe("2026-12-06");
  });

  it("refuses non-positive or over-limit amounts without writing", async () => {
    const { store, col } = memory();
    expect(await store.reserve({ ...base, intentId: "i-1", amountTinybars: 0n })).toBe("EXCEEDED");
    expect(await store.reserve({ ...base, intentId: "i-1", amountTinybars: 2_000_000_001n })).toBe("EXCEEDED");
    expect(col.insertOne).not.toHaveBeenCalled();
  });

  it("uses majority, journaled writes and propagates unexpected failures", async () => {
    const { store, col } = memory();
    await store.reserve({ ...base, intentId: "i-1", amountTinybars: 1n });
    expect(col.updateOne.mock.calls[0][2]).toEqual({ writeConcern: { w: "majority", j: true } });
    col.insertOne.mockRejectedValueOnce(new Error("down"));
    await expect(store.reserve({ ...base, intentId: "i-2", amountTinybars: 1n, now: new Date("2026-12-08T00:00:00.000Z") })).rejects.toThrow("down");
  });
});
