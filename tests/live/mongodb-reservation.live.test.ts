import { randomUUID } from "node:crypto";
import { MongoClient } from "mongodb";
import { describe, expect, it } from "vitest";
import { loadServerConfig, requireDatabaseConfig } from "@/lib/config";
import { COLLECTION_INDEXES } from "@/lib/mongodb";
import { createMongoSwapReservationStore, type ExecutionReservationRecord } from "@/modules/web3/saucerswap/reservation-store";
import type { SwapReservation } from "@/modules/web3/saucerswap/receipt";
import { fixtureLiveApprovedIntent, fixtureSwapQuote } from "../fixtures/contracts";

// Separate opt-in because this probe writes to the configured deployment.
describe.skipIf(process.env.AURA_MONGO_RESERVATION_TEST !== "1")("MongoDB execution reservation recovery", () => {
  it("claims once and recovers the same terms through a new client", async () => {
    const { uri, database } = requireDatabaseConfig(loadServerConfig());
    const name = "aura_test_reservation_" + randomUUID().replaceAll("-", "");
    const first = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
    const second = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
    const collection = second.db(database).collection<ExecutionReservationRecord>(name);
    let created = false;
    let stage = "creating the isolated collection";
    try {
      const original = await first.db(database).createCollection<ExecutionReservationRecord>(name);
      created = true;
      stage = "creating execution indexes";
      await original.createIndexes(COLLECTION_INDEXES.executions);
      const trader = "0.0.7777";
      const quote = { ...fixtureSwapQuote, network: "hedera-testnet" as const, provenance: "LIVE" as const,
        provider: "saucerswap-v1", actor: trader, tokenIn: "HBAR", tokenOut: "0.0.1183558" };
      const saved: SwapReservation = { executionId: "fixture-execution", transactionId: trader + "@1700000000.123456789",
        tradingAddress: "0x1234567890123456789012345678901234567890", quote,
        intent: { ...fixtureLiveApprovedIntent, network: quote.network, chainId: 296, actor: trader, recipient: trader,
          executionMode: "AGENT_AUTONOMOUS", allowlistedRouter: "0.0.19264", tokenIn: quote.tokenIn, tokenOut: quote.tokenOut,
          amountIn: quote.amountIn } };
      stage = "claiming the reservation";
      const store = createMongoSwapReservationStore(original);
      expect((await Promise.all([store.reserve(saved), store.reserve(saved)])).sort()).toEqual(["ALREADY_RESERVED", "RESERVED"]);
      await first.close();
      stage = "recovering through a new client";
      const recovered = createMongoSwapReservationStore(collection);
      expect(await recovered.load(saved.intent.intentId)).toEqual(saved);
      expect(await recovered.reserve(saved)).toBe("ALREADY_RESERVED");
      await expect(recovered.reserve({ ...saved, transactionId: trader + "@1700000001.123456789" })).rejects.toThrow("Conflicting");
      expect(await collection.countDocuments()).toBe(1);
    } catch {
      throw new Error("MongoDB reservation check failed while " + stage);
    } finally {
      try {
        if (created) {
          await collection.drop();
          expect(await second.db(database).listCollections({ name }, { nameOnly: true }).hasNext()).toBe(false);
        }
      } catch {
        throw new Error("Verify cleanup of isolated test collection " + name);
      } finally {
        await Promise.all([first.close(), second.close()]);
      }
    }
  }, 60000);
});
