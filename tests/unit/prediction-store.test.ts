import { describe, expect, it, vi } from "vitest";
import { MongoServerError, type Collection } from "mongodb";
import type { PredictionRecord } from "@/modules/web3/commitment";
import { createMongoPredictionStore } from "@/modules/web3/prediction-store";

function collection() {
  return {
    findOne: vi.fn(async () => null),
    insertOne: vi.fn(async (doc: Record<string, unknown>) => { doc._id = "generated"; return { acknowledged: true }; }),
    updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
  };
}
const asCollection = (col: ReturnType<typeof collection>) => col as unknown as Collection<PredictionRecord>;
const record = { predictionId: "p-1", status: "PRIVATE_PENDING", salt: "a".repeat(64) } as PredictionRecord;

describe("MongoDB prediction store", () => {
  it("inserts a copy and treats a duplicate prediction ID as not inserted", async () => {
    const col = collection();
    const store = createMongoPredictionStore(asCollection(col));
    await expect(store.insert(record)).resolves.toBe(true);
    expect(record).not.toHaveProperty("_id");
    col.insertOne.mockRejectedValueOnce(new MongoServerError({ message: "E11000", code: 11000 }));
    await expect(store.insert(record)).resolves.toBe(false);
    col.insertOne.mockRejectedValueOnce(new Error("down"));
    await expect(store.insert(record)).rejects.toThrow("down");
  });

  it("transitions conditionally and never rewrites the committed payload, salt or hash", async () => {
    const col = collection();
    const store = createMongoPredictionStore(asCollection(col));
    await store.transition("p-1", ["PRIVATE_PENDING"], {
      status: "COMMITTED", updatedAt: "t", salt: "b".repeat(64), commitmentHash: "c".repeat(64),
      signedPrediction: {} as PredictionRecord["signedPrediction"], predictionId: "other",
    });
    expect(col.updateOne).toHaveBeenCalledWith({ predictionId: "p-1", status: { $in: ["PRIVATE_PENDING"] } }, { $set: { status: "COMMITTED", updatedAt: "t" } });
    col.updateOne.mockResolvedValueOnce({ modifiedCount: 0 });
    await expect(store.transition("p-1", ["PRIVATE_PENDING"], { status: "COMMITTED" })).resolves.toBe(false);
  });

  it("reads without the internal document ID", async () => {
    const col = collection();
    await createMongoPredictionStore(asCollection(col)).get("p-1");
    expect(col.findOne).toHaveBeenCalledWith({ predictionId: "p-1" }, { projection: { _id: 0 } });
  });
});
