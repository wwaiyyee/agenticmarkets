import { describe, expect, it, vi } from "vitest";
import { createHistoryHandler, listInvestigationHistory } from "@/lib/history";

const database = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock("@/lib/mongodb", () => ({
  COLLECTIONS: { investigations: "investigations" }, getCollection: async () => database,
}));
const owner = "0x1111111111111111111111111111111111111111";
const other = "0x2222222222222222222222222222222222222222";
const summary = {
  investigationId: "investigation-1", network: "hedera-testnet", createdAt: "2026-12-05T10:00:00.000Z",
  investigationState: "CREATED", executionState: "NOT_REQUESTED", predictionState: "PRIVATE_PENDING",
} as const;

describe("private investigation history", () => {
  it("requires a session and rejects client-selected owners and unbounded queries", async () => {
    const list = vi.fn(async () => ({ items: [], nextCursor: null }));
    const unauthenticated = createHistoryHandler({ getSession: async () => null, list });
    expect((await unauthenticated(new Request("http://localhost/api/investigations"))).status).toBe(401);
    const handler = createHistoryHandler({ getSession: async () => ({ address: owner }), list });
    for (const query of [`userAddress=${other}`, "limit=51", "limit=0", "cursor=invalid"]) {
      expect((await handler(new Request(`http://localhost/api/investigations?${query}`))).status).toBe(400);
    }
    expect(list).not.toHaveBeenCalled();
    const response = await handler(new Request("http://localhost/api/investigations"));
    expect(response.status).toBe(200);
    expect(list).toHaveBeenCalledWith(owner, { limit: 20 });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("does not turn database errors into empty histories or expose private fields", async () => {
    const fail = createHistoryHandler({ getSession: async () => ({ address: owner }), list: async () => { throw new Error("sensitive failure"); } });
    const response = await fail(new Request("http://localhost/api/investigations"));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("sensitive failure");
    const success = createHistoryHandler({ getSession: async () => ({ address: owner }), list: async () => ({
      items: [{ ...summary, privatePrediction: "secret", salt: "secret" }], nextCursor: null,
    }) });
    const body = await (await success(new Request("http://localhost/api/investigations"))).text();
    expect(body).not.toContain("secret");
    expect(body).toContain("investigation-1");
  });

  it("filters every database page by the session owner and projects only public statuses", async () => {
    const cursor = { sort: vi.fn(), limit: vi.fn(), toArray: vi.fn(async () => [summary, { ...summary, investigationId: "older" }]) };
    cursor.sort.mockReturnValue(cursor); cursor.limit.mockReturnValue(cursor);
    database.find.mockReturnValue(cursor);
    const first = await listInvestigationHistory(owner, { limit: 1 });
    expect(first.items).toEqual([summary]);
    expect(first.nextCursor).toBeTruthy();
    expect(database.find.mock.calls.at(-1)?.[0]).toEqual({ userAddress: owner });
    expect(database.find.mock.calls.at(-1)?.[1].projection).toEqual({
      _id: 0, investigationId: 1, network: 1, createdAt: 1, investigationState: 1, executionState: 1, predictionState: 1,
    });
    await listInvestigationHistory(other, { limit: 1, cursor: first.nextCursor! });
    expect(database.find.mock.calls.at(-1)?.[0]).toMatchObject({ userAddress: other, $or: [
      { createdAt: { $lt: summary.createdAt } },
      { createdAt: summary.createdAt, investigationId: { $lt: summary.investigationId } },
    ] });
    expect(cursor.limit).toHaveBeenLastCalledWith(2);
  });
});
