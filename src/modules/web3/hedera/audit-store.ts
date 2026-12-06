import "server-only";
import { MongoServerError, type Collection } from "mongodb";
import type { AuditAttempt, AuditEventRecord, AuditEventStore, VerifiedProof } from "./publisher";

function isDuplicateKey(error: unknown): boolean {
  return error instanceof MongoServerError && error.code === 11000;
}

/**
 * MongoDB `audit_events` outbox. Uniqueness on eventId (and on topicId + sequence
 * once verified) comes from the indexes in src/lib/mongodb.ts. Every state change
 * is a conditional update, so concurrent workers cannot both claim an attempt.
 */
export function createMongoAuditEventStore(collection: Collection<AuditEventRecord>, clock: () => Date = () => new Date()): AuditEventStore {
  return {
    async get(eventId) {
      return collection.findOne({ eventId }, { projection: { _id: 0 } });
    },

    async insert(record) {
      try {
        // insertOne mutates its argument with _id; never hand it the caller's object.
        await collection.insertOne({ ...record, attempts: [...record.attempts] });
        return true;
      } catch (error) {
        if (isDuplicateKey(error)) return false;
        throw error;
      }
    },

    async addAttempt(eventId: string, expectedAttempts: number, attempt: AuditAttempt) {
      const result = await collection.updateOne(
        { eventId, state: { $ne: "VERIFIED" }, attempts: { $size: expectedAttempts } },
        { $push: { attempts: attempt }, $set: { state: "RESERVED", updatedAt: clock().toISOString() } },
      );
      return result.modifiedCount === 1;
    },

    async markSubmitted(eventId: string, transactionId: string) {
      await collection.updateOne(
        { eventId, state: "RESERVED", "attempts.transactionId": transactionId },
        { $set: { state: "SUBMITTED", updatedAt: clock().toISOString() } },
      );
    },

    async markVerified(eventId: string, proof: VerifiedProof) {
      await collection.updateOne(
        { eventId, state: { $ne: "VERIFIED" }, "attempts.transactionId": proof.transactionId },
        { $set: { ...proof, state: "VERIFIED", updatedAt: clock().toISOString() } },
      );
    },
  };
}
