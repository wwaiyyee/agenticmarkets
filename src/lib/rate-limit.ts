import "server-only";
import { MongoServerError } from "mongodb";
import { COLLECTIONS, getCollection } from "./mongodb";
import { sha256Hex } from "@/shared/canonical";

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number, now: Date): Promise<{
    allowed: boolean;
    retryAfterSeconds: number;
  }>;
}

type RateLimitRecord = { _id: string; count: number; expiresAt: Date };

/** Persistent atomic buckets work across serverless instances; no in-memory fallback. */
export const mongoRateLimiter: RateLimiter = {
  async consume(key, limit, windowMs, now) {
    const bucket = Math.floor(now.getTime() / windowMs);
    const expiresAt = new Date((bucket + 1) * windowMs);
    const collection = await getCollection<RateLimitRecord>(COLLECTIONS.rateLimits);
    const filter = { _id: sha256Hex(`${key}:${bucket}`) };
    const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt } };
    const record = await collection.findOneAndUpdate(filter, update, {
      upsert: true, returnDocument: "after",
    }).catch(async error => {
      // Concurrent first inserts can race on _id; only the failed write is retried.
      if (!(error instanceof MongoServerError) || error.code !== 11000) throw error;
      return collection.findOneAndUpdate(filter, update, { returnDocument: "after" });
    });
    return {
      allowed: record !== null && record.count <= limit,
      retryAfterSeconds: Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000)),
    };
  },
};
