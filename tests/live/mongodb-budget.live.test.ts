import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { describe, expect, it } from "vitest";
import { loadServerConfig, requireDatabaseConfig } from "@/lib/config";
import { COLLECTION_INDEXES } from "@/lib/mongodb";
import { createMongoDailyBudgetStore, type DailyBudgetRecord } from "@/modules/web3/saucerswap/budget-store";

/**
 * Opt-in: AURA_MONGO_BUDGET_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/mongodb-budget.live.test.ts
 * Writes only to a temporary collection (with the real executions indexes) and drops it. No funds move.
 */
describe.skipIf(process.env.AURA_MONGO_BUDGET_TEST !== "1")("MongoDB atomic daily budget", () => {
  it("lets only the reservations that fit win under concurrency on the real deployment", async () => {
    const { uri, database } = requireDatabaseConfig(loadServerConfig());
    const name = "aura_test_budget_" + randomUUID().replaceAll("-", "");
    const clients = [new MongoClient(uri, { serverSelectionTimeoutMS: 6000 }), new MongoClient(uri, { serverSelectionTimeoutMS: 6000 })];
    let created = false;
    let stage = "creating the isolated collection";
    try {
      const collection = await clients[0].db(database).createCollection<DailyBudgetRecord>(name);
      created = true;
      stage = "creating execution indexes";
      await collection.createIndexes(COLLECTION_INDEXES.executions);
      // Two independent clients race, like two server instances.
      const stores = clients.map(c => createMongoDailyBudgetStore(c.db(database).collection<DailyBudgetRecord>(name)));
      const now = new Date();
      const base = { account: "0.0.7777", limitTinybars: 2_000_000_000n, now };
      stage = "racing reservations";
      const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
        stores[i % 2].reserve({ ...base, intentId: `race-${i}`, amountTinybars: 500_000_000n })));
      expect(results.filter(r => r === "RESERVED")).toHaveLength(4);
      expect(results.filter(r => r === "EXCEEDED")).toHaveLength(8);
      stage = "checking idempotency and totals";
      const winner = `race-${results.indexOf("RESERVED")}`;
      expect(await stores[1].reserve({ ...base, intentId: winner, amountTinybars: 500_000_000n })).toBe("ALREADY_RESERVED");
      expect(await stores[0].spent(base.account, now)).toBe(2_000_000_000n);
      expect(await collection.countDocuments()).toBe(1);
      console.info(JSON.stringify({ reserved: 4, exceeded: 8, spentTinybars: "2000000000", documents: 1 }));
    } catch (error) {
      throw new Error("MongoDB budget check failed while " + stage + (error instanceof Error && error.name === "AssertionError" ? ": " + error.message : ""));
    } finally {
      try {
        if (created) await clients[0].db(database).collection(name).drop();
      } finally {
        await Promise.all(clients.map(c => c.close()));
      }
    }
  }, 60_000);
});
