import { describe, expect, it, vi } from "vitest";
import { HcsProofError } from "@/modules/web3/hedera/mirror";
import {
  createHcsPublisher, HCS_ATTEMPT_EXPIRY_MARGIN_MS, HCS_TX_VALID_SECONDS,
  type AuditEventRecord, type AuditEventStore, type HcsSubmitter,
} from "@/modules/web3/hedera/publisher";

const TOPIC = "0.0.456";
const START = 1_700_000_000_000;
const event = { eventType: "DECISION_FINALIZED" as const, eventId: "decision-finalized:inv-1", investigationId: "inv-1", digest: "c".repeat(64) };

function memoryStore(): AuditEventStore & { records: Map<string, AuditEventRecord> } {
  const records = new Map<string, AuditEventRecord>();
  const clone = (record: AuditEventRecord) => structuredClone(record);
  return {
    records,
    async get(id) { const record = records.get(id); return record ? clone(record) : null; },
    async insert(record) { if (records.has(record.eventId)) return false; records.set(record.eventId, clone(record)); return true; },
    async addAttempt(id, expected, attempt) {
      const record = records.get(id);
      if (!record || record.state === "VERIFIED" || record.attempts.length !== expected) return false;
      record.attempts.push(attempt);
      record.state = "RESERVED";
      return true;
    },
    async markSubmitted(id, transactionId) {
      const record = records.get(id);
      if (record && record.state === "RESERVED" && record.attempts.at(-1)?.transactionId === transactionId) record.state = "SUBMITTED";
    },
    async markVerified(id, proof) {
      const record = records.get(id);
      if (record && record.state !== "VERIFIED") Object.assign(record, proof, { state: "VERIFIED" });
    },
  };
}

type Answer = "NOT_INDEXED" | "UNAVAILABLE" | "TRANSACTION_NOT_SUCCESSFUL" | "INVALID_PROOF" | "VERIFIED";

function harness(answers: Record<string, Answer[]> = {}) {
  let clock = START;
  let counter = 0;
  const store = memoryStore();
  const submitted: string[] = [];
  const submitter: HcsSubmitter = {
    newTransactionId: () => `0.0.123@${Math.floor(clock / 1000)}.${String(counter++).padStart(9, "0")}`,
    submit: vi.fn(async ({ transactionId }) => {
      // The reservation must already be durable when signing happens.
      expect([...store.records.values()].some(record => record.attempts.some(attempt => attempt.transactionId === transactionId))).toBe(true);
      submitted.push(transactionId);
    }),
  };
  const readProof = vi.fn(async ({ transactionId, message }: { transactionId: string; topicId: string; message: string }) => {
    const queue = answers[transactionId] ?? [];
    const answer = queue.length > 1 ? queue.shift()! : queue[0] ?? "NOT_INDEXED";
    if (answer !== "VERIFIED") throw new HcsProofError(answer);
    const { createHash } = await import("node:crypto");
    return {
      status: "VERIFIED" as const, provenance: "LIVE" as const, network: "hedera-testnet" as const, topicId: TOPIC,
      transactionId, payerAccountId: "0.0.123", sequenceNumber: String(submitted.indexOf(transactionId) + 1),
      consensusTimestamp: `${transactionId.split("@")[1].split(".")[0]}.123456789`,
      messageHash: createHash("sha256").update(message, "utf8").digest("hex"), chargedFeeTinybars: "476282",
    };
  });
  const sleep = vi.fn(async (ms: number) => { clock += ms; });
  const publisher = createHcsPublisher({ topicId: TOPIC, store, submitter, readProof, now: () => clock, sleep, verifyDelaysMs: [10, 10, 10] });
  return { publisher, store, submitter, submitted, readProof, sleep, advance: (ms: number) => { clock += ms; } };
}

const firstTx = `0.0.123@${START / 1000}.000000000`;
const expiry = HCS_TX_VALID_SECONDS * 1000 + HCS_ATTEMPT_EXPIRY_MARGIN_MS + 1;

describe("HCS publisher outbox", () => {
  it("reserves before signing, then verifies after indexing delay", async () => {
    const h = harness({ [firstTx]: ["NOT_INDEXED", "VERIFIED"] });
    const result = await h.publisher.publish(event);
    expect(result).toMatchObject({ status: "VERIFIED", receipt: { eventId: event.eventId, topicId: TOPIC, transactionId: firstTx, sequenceNumber: "1", state: "VERIFIED", provenance: "LIVE" } });
    expect(h.submitted).toEqual([firstTx]);
    expect(h.store.records.get(event.eventId)).toMatchObject({ state: "VERIFIED", sequenceNumber: "1", chargedFeeTinybars: "476282" });
  });

  it("treats a thrown submission as unknown and still finds the landed message", async () => {
    const h = harness({ [firstTx]: ["VERIFIED"] });
    vi.mocked(h.submitter.submit).mockRejectedValueOnce(new Error("timeout"));
    await expect(h.publisher.publish(event)).resolves.toMatchObject({ status: "VERIFIED" });
    expect(h.submitter.submit).toHaveBeenCalledTimes(1);
  });

  it("returns the stored receipt for a repeated verified event without network calls", async () => {
    const h = harness({ [firstTx]: ["VERIFIED"] });
    await h.publisher.publish(event);
    h.readProof.mockClear();
    await expect(h.publisher.publish(event)).resolves.toMatchObject({ status: "VERIFIED", receipt: { transactionId: firstTx } });
    expect(h.readProof).not.toHaveBeenCalled();
    expect(h.submitter.submit).toHaveBeenCalledTimes(1);
  });

  it("keeps an unindexed attempt pending inside its validity window", async () => {
    const h = harness();
    await expect(h.publisher.publish(event)).resolves.toMatchObject({ status: "PENDING", reason: "NOT_INDEXED", transactionId: firstTx });
    await expect(h.publisher.publish(event)).resolves.toMatchObject({ status: "PENDING" });
    await expect(h.publisher.reconcile(event.eventId)).resolves.toMatchObject({ status: "PENDING" });
    expect(h.submitted).toEqual([firstTx]);
  });

  it("rejects a different payload under an existing event ID", async () => {
    const h = harness();
    await h.publisher.publish(event);
    await expect(h.publisher.publish({ ...event, digest: "d".repeat(64) })).rejects.toMatchObject({ code: "EVENT_CONFLICT" });
  });

  it("sends a new attempt only after the old transaction can no longer execute", async () => {
    const h = harness();
    await h.publisher.publish(event);
    h.advance(expiry);
    const result = await h.publisher.reconcile(event.eventId);
    expect(h.submitted).toHaveLength(2);
    expect(result).toMatchObject({ status: "PENDING", transactionId: h.submitted[1] });
    expect(h.store.records.get(event.eventId)?.attempts).toHaveLength(2);
  });

  it("retries at once after a definitive non-success", async () => {
    const h = harness({ [firstTx]: ["TRANSACTION_NOT_SUCCESSFUL"] });
    await h.publisher.publish(event);
    expect(h.submitted).toHaveLength(2);
  });

  it("never resubmits while the mirror is unavailable, even after expiry", async () => {
    const h = harness({ [firstTx]: ["UNAVAILABLE"] });
    await expect(h.publisher.publish(event)).resolves.toMatchObject({ status: "PENDING", reason: "UNAVAILABLE" });
    h.advance(expiry);
    await expect(h.publisher.reconcile(event.eventId)).resolves.toMatchObject({ status: "PENDING", reason: "UNAVAILABLE" });
    expect(h.submitted).toEqual([firstTx]);
  });

  it("stops on mismatched evidence instead of resubmitting", async () => {
    const h = harness({ [firstTx]: ["INVALID_PROOF"] });
    await expect(h.publisher.publish(event)).rejects.toMatchObject({ code: "INVALID_PROOF" });
    expect(h.submitted).toEqual([firstTx]);
  });

  it("caps the number of paid attempts", async () => {
    const h = harness();
    await h.publisher.publish(event);
    for (let attempt = 2; attempt <= 3; attempt++) {
      h.advance(expiry);
      await h.publisher.reconcile(event.eventId);
    }
    h.advance(expiry);
    await expect(h.publisher.reconcile(event.eventId)).rejects.toMatchObject({ code: "ATTEMPTS_EXHAUSTED" });
    expect(h.submitted).toHaveLength(3);
  });

  it("lets only one of two concurrent callers submit", async () => {
    const h = harness({ [firstTx]: ["VERIFIED"] });
    const [a, b] = await Promise.all([h.publisher.publish(event), h.publisher.publish(event)]);
    expect(h.submitted).toEqual([firstTx]);
    expect([a.status, b.status]).toContain("VERIFIED");
  });

  it("prefers the earliest attempt when duplicates both landed", async () => {
    const h = harness();
    await h.publisher.publish(event);
    h.advance(expiry);
    await h.publisher.reconcile(event.eventId);
    const [early, late] = h.store.records.get(event.eventId)!.attempts.map(attempt => attempt.transactionId);
    h.readProof.mockImplementation(async ({ transactionId, message }) => {
      const { createHash } = await import("node:crypto");
      return {
        status: "VERIFIED" as const, provenance: "LIVE" as const, network: "hedera-testnet" as const, topicId: TOPIC, transactionId,
        payerAccountId: "0.0.123", sequenceNumber: transactionId === early ? "1" : "2", consensusTimestamp: "1700000001.000000001",
        messageHash: createHash("sha256").update(message, "utf8").digest("hex"), chargedFeeTinybars: "1",
      };
    });
    await expect(h.publisher.reconcile(event.eventId)).resolves.toMatchObject({ receipt: { transactionId: early, sequenceNumber: "1" } });
    expect(late).not.toBe(early);
  });
});
