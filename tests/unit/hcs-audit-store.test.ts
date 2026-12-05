import { describe, expect, it, vi } from "vitest";
import { MongoServerError, type Collection } from "mongodb";
import { createMongoAuditEventStore } from "@/modules/web3/hedera/audit-store";
import type { AuditEventRecord } from "@/modules/web3/hedera/publisher";

const record: AuditEventRecord = {
  eventId: "e-1", eventType: "DECISION_FINALIZED", topicId: "0.0.456", message: "{}", messageHash: "a".repeat(64),
  state: "RESERVED", attempts: [{ transactionId: "0.0.123@1700000000.000000000", reservedAt: "2026-12-06T00:00:00.000Z" }],
  createdAt: "2026-12-06T00:00:00.000Z", updatedAt: "2026-12-06T00:00:00.000Z",
};
const clock = () => new Date("2026-12-06T01:00:00.000Z");

function collection(overrides: Partial<Record<"findOne" | "insertOne" | "updateOne", ReturnType<typeof vi.fn>>> = {}) {
  return {
    findOne: vi.fn(async () => null),
    insertOne: vi.fn(async (doc: Record<string, unknown>) => { doc._id = "generated"; return { acknowledged: true }; }),
    updateOne: vi.fn(async () => ({ modifiedCount: 1 })),
    ...overrides,
  };
}

describe("MongoDB audit event store", () => {
  it("does not leak driver mutations into the caller's record", async () => {
    const col = collection();
    const store = createMongoAuditEventStore(col as unknown as Collection<AuditEventRecord>, clock);
    await expect(store.insert(record)).resolves.toBe(true);
    expect(record).not.toHaveProperty("_id");
  });

  it("reports a duplicate event ID as not inserted and rethrows other failures", async () => {
    const duplicate = new MongoServerError({ message: "E11000 duplicate key", code: 11000 });
    const store = createMongoAuditEventStore(collection({ insertOne: vi.fn().mockRejectedValue(duplicate) }) as unknown as Collection<AuditEventRecord>, clock);
    await expect(store.insert(record)).resolves.toBe(false);
    const failing = createMongoAuditEventStore(collection({ insertOne: vi.fn().mockRejectedValue(new Error("down")) }) as unknown as Collection<AuditEventRecord>, clock);
    await expect(failing.insert(record)).rejects.toThrow("down");
  });

  it("claims a new attempt only with a compare-and-set on the attempt count", async () => {
    const col = collection({ updateOne: vi.fn().mockResolvedValueOnce({ modifiedCount: 1 }).mockResolvedValueOnce({ modifiedCount: 0 }) });
    const store = createMongoAuditEventStore(col as unknown as Collection<AuditEventRecord>, clock);
    const attempt = { transactionId: "0.0.123@1700001000.000000000", reservedAt: "2026-12-06T01:00:00.000Z" };
    await expect(store.addAttempt("e-1", 1, attempt)).resolves.toBe(true);
    await expect(store.addAttempt("e-1", 1, attempt)).resolves.toBe(false);
    expect(col.updateOne.mock.calls[0]).toEqual([
      { eventId: "e-1", state: { $ne: "VERIFIED" }, attempts: { $size: 1 } },
      { $push: { attempts: attempt }, $set: { state: "RESERVED", updatedAt: "2026-12-06T01:00:00.000Z" } },
    ]);
  });

  it("only verifies a transaction that belongs to the record and never overwrites a verified one", async () => {
    const col = collection();
    const store = createMongoAuditEventStore(col as unknown as Collection<AuditEventRecord>, clock);
    const proof = { transactionId: record.attempts[0].transactionId, sequenceNumber: "1", consensusTimestamp: "1700000001.000000001", chargedFeeTinybars: "1" };
    await store.markVerified("e-1", proof);
    expect(col.updateOne).toHaveBeenCalledWith(
      { eventId: "e-1", state: { $ne: "VERIFIED" }, "attempts.transactionId": proof.transactionId },
      { $set: { ...proof, state: "VERIFIED", updatedAt: "2026-12-06T01:00:00.000Z" } },
    );
    await store.markSubmitted("e-1", proof.transactionId);
    expect(col.updateOne).toHaveBeenLastCalledWith(
      { eventId: "e-1", state: "RESERVED", "attempts.transactionId": proof.transactionId },
      { $set: { state: "SUBMITTED", updatedAt: "2026-12-06T01:00:00.000Z" } },
    );
  });

  it("reads without exposing the internal document ID", async () => {
    const col = collection({ findOne: vi.fn(async () => record) });
    await createMongoAuditEventStore(col as unknown as Collection<AuditEventRecord>, clock).get("e-1");
    expect(col.findOne).toHaveBeenCalledWith({ eventId: "e-1" }, { projection: { _id: 0 } });
  });
});
