import { beforeEach, expect, it, vi } from "vitest";
import type { Collection, Document } from "mongodb";
import { createUserSwapVerificationHandler } from "@/lib/user-swap-verification";
import type { ExecutionReceipt } from "@/shared/types";
import { fixtureExecutionReceipt, fixtureLiveApprovedIntent, fixtureUnsignedTransaction } from "../fixtures/contracts";
import { flowFixture } from "./investigation-flow-fixture";

vi.mock("@/lib/services", () => ({ createServiceRegistry: () => { throw new Error("injected in tests"); } }));

const owner = `0x${"1".repeat(40)}`, tx = `0x${"ab".repeat(32)}`, origin = "https://aura.test";
const intent = { ...fixtureLiveApprovedIntent, actor: owner, recipient: owner };
let row: Record<string, unknown>;
const updates: unknown[] = [];

function memoryCollection() {
  return {
    findOne: vi.fn(async (filter: { investigationId: string; userAddress: string }) =>
      filter.investigationId === row.investigationId && filter.userAddress === row.userAddress ? structuredClone(row) : null),
    updateOne: vi.fn(async (filter: Record<string, unknown>, update: { $set: Record<string, unknown> }) => {
      const continuation = row.continuation as { status: string; intent: { intentId: string } };
      const statuses = (filter["continuation.status"] as { $in: string[] }).$in;
      if (filter.userAddress !== row.userAddress || continuation.intent.intentId !== filter["continuation.intent.intentId"] || !statuses.includes(continuation.status)) return { matchedCount: 0 };
      updates.push(update.$set);
      const set = update.$set;
      row = { ...row, executionState: set.executionState, continuation: { ...continuation, status: set["continuation.status"], receipt: set["continuation.receipt"], updatedAt: set["continuation.updatedAt"] } };
      return { matchedCount: 1 };
    }),
  };
}

function handler(receipt: Partial<ExecutionReceipt> | Error, address = owner) {
  const verifyTransaction = vi.fn(async () => {
    if (receipt instanceof Error) throw receipt;
    return { ...fixtureExecutionReceipt, intentId: intent.intentId, transactionRef: tx, provenance: "LIVE" as const, ...receipt };
  });
  const collection = memoryCollection();
  const handle = createUserSwapVerificationHandler({
    origin: () => origin, session: async () => ({ address }), limit: async () => true, now: () => Date.parse("2026-12-06T10:00:00Z"),
    collection: async () => collection as unknown as Collection<Document>, web3: () => ({ verifyTransaction }),
  });
  return { handle, verifyTransaction, collection };
}
const request = (body: unknown = { transactionHash: tx }, from = origin) =>
  new Request(`${origin}/api/investigations/x/execution`, { method: "POST", headers: { origin: from }, body: JSON.stringify(body) });

beforeEach(() => {
  updates.length = 0;
  const record = flowFixture();
  row = { ...record, userAddress: owner, executionState: "PREPARED",
    continuation: { status: "PREPARED", updatedAt: "2026-12-06T09:59:00.000Z", reasons: [], intent, transactions: [{ ...fixtureUnsignedTransaction, from: owner }] } };
});

it("stores a verified CONFIRMED receipt for the prepared Sepolia intent", async () => {
  const { handle, verifyTransaction } = handler({ status: "CONFIRMED", verified: true });
  const response = await handle(request(), row.investigationId as string);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ status: "CONFIRMED", receipt: { status: "CONFIRMED", verified: true, transactionRef: tx } });
  expect(verifyTransaction).toHaveBeenCalledWith("ethereum-sepolia", tx, intent.intentId);
  expect(updates[0]).toMatchObject({ "continuation.status": "CONFIRMED", executionState: "CONFIRMED", "progress.execution": { status: "SUCCEEDED" } });
});

it("records a REVERTED receipt of the prepared transaction as FAILED", async () => {
  const { handle } = handler({ status: "REVERTED", verified: false, failureReason: "Transaction reverted on chain." });
  const response = await handle(request(), row.investigationId as string);
  expect(await response.json()).toMatchObject({ status: "FAILED" });
  expect(updates[0]).toMatchObject({ "continuation.status": "FAILED", executionState: "FAILED" });
});

it("leaves state unchanged for pending, unrelated or unverified transactions", async () => {
  const { handle } = handler({ status: "UNKNOWN", verified: false, failureReason: "Signed calldata differs from the prepared transaction." });
  const response = await handle(request(), row.investigationId as string);
  expect(response.status).toBe(202);
  expect(await response.json()).toMatchObject({ status: "PENDING", receipt: { status: "UNKNOWN", reason: "Signed calldata differs from the prepared transaction." } });
  expect(updates).toHaveLength(0);
  const { handle: confirmedButUnverified } = handler({ status: "CONFIRMED", verified: false });
  expect((await confirmedButUnverified(request(), row.investigationId as string)).status).toBe(202);
  expect(updates).toHaveLength(0);
});

it("returns the stored final receipt for the same hash and refuses a different one", async () => {
  const { handle } = handler({ status: "CONFIRMED", verified: true });
  await handle(request(), row.investigationId as string);
  const { handle: again, verifyTransaction } = handler({ status: "CONFIRMED", verified: true });
  expect((await again(request(), row.investigationId as string)).status).toBe(200);
  expect((await again(request({ transactionHash: `0x${"cd".repeat(32)}` }), row.investigationId as string)).status).toBe(409);
  expect(verifyTransaction).not.toHaveBeenCalled();
});

it("rejects other origins, other owners, malformed hashes and non-Sepolia intents without verifying", async () => {
  const { handle, verifyTransaction } = handler({ status: "CONFIRMED", verified: true });
  const id = row.investigationId as string;
  expect((await handle(request(undefined, "https://evil.test"), id)).status).toBe(403);
  expect((await handle(request({ transactionHash: "0x1234" }), id)).status).toBe(400);
  expect((await handle(request({ transactionHash: tx, extra: true }), id)).status).toBe(400);
  expect((await handler({ status: "CONFIRMED", verified: true }, `0x${"2".repeat(40)}`).handle(request(), id)).status).toBe(404);
  row = { ...row, continuation: { ...(row.continuation as object), intent: { ...intent, network: "hedera-testnet", chainId: 296, executionMode: "AGENT_AUTONOMOUS" } } };
  expect((await handle(request(), id)).status).toBe(409);
  expect(verifyTransaction).not.toHaveBeenCalled();
});

it("fails closed without changing state when verification is unavailable", async () => {
  const { handle } = handler(new Error("RPC down"));
  const response = await handle(request(), row.investigationId as string);
  expect(response.status).toBe(503);
  expect(updates).toHaveLength(0);
});
