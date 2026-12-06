import { describe, expect, it, vi } from "vitest";
import { MongoServerError, type Collection } from "mongodb";
import type { ApprovedTradeIntent, UnsignedTransaction } from "@/shared/types";
import { decisionAuditFromRecord } from "@/modules/web3/decision-audit";
import { encodeHcsEvent } from "@/modules/web3/hedera/events";
import type { AuditEventRecord } from "@/modules/web3/hedera/publisher";
import { createMongoPreparedSwapStore, type PreparedSwapRecord } from "@/modules/web3/uniswap/prepared-store";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";

describe("decision audit lookup", () => {
  const { message, messageHash } = encodeHcsEvent({ eventType: "DECISION_FINALIZED", eventId: "decision-finalized:inv-1", investigationId: "inv-1", digest: "d".repeat(64) });
  const record: AuditEventRecord = {
    eventId: "decision-finalized:inv-1", eventType: "DECISION_FINALIZED", topicId: "0.0.11750180", message, messageHash, state: "VERIFIED",
    attempts: [], createdAt: "2026-12-06T00:00:00.000Z", updatedAt: "2026-12-06T00:00:00.000Z",
  };

  it("reports the decoded digest of a verified decision", () => {
    expect(decisionAuditFromRecord(record)).toEqual({ eventId: record.eventId, eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: "d".repeat(64) });
  });

  it("never reports an unverified record as verified, and rejects inconsistent records", () => {
    expect(decisionAuditFromRecord({ ...record, state: "SUBMITTED" })?.state).toBe("SUBMITTED");
    expect(decisionAuditFromRecord({ ...record, state: "RESERVED" })?.state).toBe("SUBMITTED");
    expect(decisionAuditFromRecord({ ...record, eventId: "decision-finalized:inv-2" })).toBeNull();
    expect(decisionAuditFromRecord({ ...record, message: "{}" })).toBeNull();
    expect(decisionAuditFromRecord(null)).toBeNull();
  });
});

describe("prepared Uniswap swap store", () => {
  const USER = "0x3333333333333333333333333333333333333333";
  const intent: ApprovedTradeIntent = { ...fixtureLiveApprovedIntent, intentId: "intent-1", network: "ethereum-sepolia", chainId: 11155111, executionMode: "USER_SIGNED", actor: USER, recipient: USER };
  const transaction: UnsignedTransaction = {
    intentId: "intent-1", network: "ethereum-sepolia", chainId: 11155111, actionType: "SWAP", target: "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3",
    calldata: "0x3593564c", value: "1000000000000000", from: USER, deadline: "1796528030",
  };
  function memory() {
    const rows: PreparedSwapRecord[] = [];
    const col = {
      insertOne: vi.fn<(doc: PreparedSwapRecord, options?: unknown) => Promise<{ acknowledged: boolean }>>(async doc => {
        if (rows.some(r => r.intentId === doc.intentId || r.executionId === doc.executionId)) throw new MongoServerError({ message: "E11000", code: 11000 });
        rows.push(structuredClone(doc));
        return { acknowledged: true };
      }),
      findOne: vi.fn(async (filter: { intentId: string }) => rows.find(r => r.intentId === filter.intentId) ?? null),
    };
    return { rows, store: createMongoPreparedSwapStore(col as unknown as Collection<PreparedSwapRecord>) };
  }

  it("stores once and returns the original prepared transaction on repeat", async () => {
    const { store } = memory();
    expect(await store.save({ executionId: "e-1", intent, transaction })).toEqual({ executionId: "e-1", intent, transaction });
    expect(await store.save({ executionId: "e-2", intent, transaction: { ...transaction, calldata: "0x3593564d" } })).toMatchObject({ executionId: "e-1", transaction: { calldata: "0x3593564c" } });
    expect(await store.load("intent-1")).toMatchObject({ executionId: "e-1" });
    expect(await store.load("absent")).toBeNull();
  });

  it("rejects mismatched or conflicting prepared swaps", async () => {
    const { store } = memory();
    await expect(store.save({ executionId: "e-1", intent, transaction: { ...transaction, intentId: "other" } })).rejects.toThrow();
    await expect(store.save({ executionId: "e-1", intent, transaction: { ...transaction, from: "0x4444444444444444444444444444444444444444" } })).rejects.toThrow();
    await expect(store.save({ executionId: "e-1", intent: { ...intent, network: "hedera-testnet", chainId: 296, executionMode: "AGENT_AUTONOMOUS" }, transaction })).rejects.toThrow();
    await store.save({ executionId: "e-1", intent, transaction });
    await expect(store.save({ executionId: "e-3", intent: { ...intent, minOut: "1" }, transaction })).rejects.toThrow("Conflicting");
  });
});
