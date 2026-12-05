import { MongoServerError } from "mongodb";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mongoRateLimiter } from "@/lib/rate-limit";

const mocks = vi.hoisted(() => ({ findOneAndUpdate: vi.fn() }));
vi.mock("@/lib/mongodb", () => ({
  COLLECTIONS: { rateLimits: "rate_limits" },
  getCollection: async () => ({ findOneAndUpdate: mocks.findOneAndUpdate }),
}));

beforeEach(() => mocks.findOneAndUpdate.mockReset());

describe("persistent rate limits", () => {
  const now = new Date("2026-12-05T10:00:15Z");
  it("checks the atomic post-increment count and uses a new bucket after the window", async () => {
    mocks.findOneAndUpdate.mockResolvedValueOnce({ count: 10 }).mockResolvedValueOnce({ count: 11 }).mockResolvedValueOnce({ count: 1 });
    expect(await mongoRateLimiter.consume("wallet", 10, 60_000, now)).toEqual({ allowed: true, retryAfterSeconds: 45 });
    expect((await mongoRateLimiter.consume("wallet", 10, 60_000, now)).allowed).toBe(false);
    await mongoRateLimiter.consume("wallet", 10, 60_000, new Date(now.getTime() + 60_000));
    const calls = mocks.findOneAndUpdate.mock.calls;
    expect(calls[0][0]).toEqual(calls[1][0]);
    expect(calls[0][0]).not.toEqual(calls[2][0]);
    expect(calls[0][2]).toEqual({ upsert: true, returnDocument: "after" });
    expect(calls[0][1].$setOnInsert.expiresAt).toEqual(new Date("2026-12-05T10:01:00Z"));
  });
  it("retries only a competing first insert and propagates other database failures", async () => {
    mocks.findOneAndUpdate.mockRejectedValueOnce(new MongoServerError({ code: 11000, message: "duplicate" })).mockResolvedValueOnce({ count: 2 });
    expect((await mongoRateLimiter.consume("wallet", 10, 60_000, now)).allowed).toBe(true);
    expect(mocks.findOneAndUpdate.mock.calls[1][2]).toEqual({ returnDocument: "after" });
    mocks.findOneAndUpdate.mockRejectedValueOnce(new Error("offline"));
    await expect(mongoRateLimiter.consume("wallet", 10, 60_000, now)).rejects.toThrow("offline");
  });
});
