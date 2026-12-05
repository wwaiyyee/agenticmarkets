import "server-only";
import { MongoServerError, type Collection } from "mongodb";
import type { PredictionRecord, PredictionStore } from "./commitment";

/** Never rewritten once the private record exists. */
const IMMUTABLE_FIELDS = ["predictionId", "signedPrediction", "salt", "commitmentHash", "commitEventId"] as const;

/**
 * MongoDB `predictions` store. The private signed forecast and salt live only here;
 * restrict this collection's database role and never project it into API responses
 * before the reveal deadline. Uniqueness on predictionId comes from src/lib/mongodb.ts.
 */
export function createMongoPredictionStore(collection: Collection<PredictionRecord>): PredictionStore {
  return {
    async get(predictionId) {
      return collection.findOne({ predictionId }, { projection: { _id: 0 } });
    },

    async insert(record) {
      try {
        // insertOne adds _id to its argument; keep the caller's object untouched.
        await collection.insertOne({ ...record });
        return true;
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000) return false;
        throw error;
      }
    },

    async transition(predictionId, from, patch) {
      const allowed: Partial<PredictionRecord> = { ...patch };
      for (const field of IMMUTABLE_FIELDS) delete allowed[field];
      const result = await collection.updateOne({ predictionId, status: { $in: from } }, { $set: allowed });
      return result.modifiedCount === 1;
    },
  };
}
