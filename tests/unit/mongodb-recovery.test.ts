import type { Db, MongoClient } from "mongodb";
import { describe, expect, it, vi } from "vitest";
import { COLLECTIONS, createMongoAccess } from "@/lib/mongodb";

function databaseFixture() {
  const createIndexes = vi.fn().mockResolvedValue([]);
  const db = { collection: vi.fn(() => ({ createIndexes })) } as unknown as Db;
  return { db, createIndexes };
}

describe("MongoDB initialization recovery", () => {
  it("shares concurrent connections and retries after an unavailable provider", async () => {
    const connected = { db: vi.fn() } as unknown as MongoClient;
    const connect = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(connected);
    const access = createMongoAccess(connect);
    const results = await Promise.allSettled([access.client("uri"), access.client("uri")]);
    expect(results.map(result => result.status)).toEqual(["rejected", "rejected"]);
    expect(connect).toHaveBeenCalledTimes(1);
    expect(await access.client("uri")).toBe(connected);
    expect(await access.client("uri")).toBe(connected);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("initializes indexes per database and connection, and retries index failures", async () => {
    const first = databaseFixture();
    const second = databaseFixture();
    first.createIndexes.mockRejectedValueOnce(new Error("index unavailable"));
    const db = vi.fn((name: string) => name === "first" ? first.db : second.db);
    const connect = vi.fn(async () => ({ db }) as unknown as MongoClient);
    const access = createMongoAccess(connect);
    await expect(access.database("uri", "first")).rejects.toThrow("index unavailable");
    const results = await Promise.all([access.database("uri", "first"), access.database("uri", "first")]);
    expect(results).toEqual([first.db, first.db]);
    expect(first.createIndexes).toHaveBeenCalledTimes(Object.keys(COLLECTIONS).length + 1);
    await access.database("uri", "second");
    expect(second.createIndexes).toHaveBeenCalledTimes(Object.keys(COLLECTIONS).length);
    await access.database("other-uri", "second");
    expect(connect).toHaveBeenCalledTimes(2);
    expect(second.createIndexes).toHaveBeenCalledTimes(Object.keys(COLLECTIONS).length * 2);
  });
});
