import { describe, expect, it, vi } from "vitest";
import { computePredictionCommitmentHash } from "@/shared/canonical";
import type { CommitmentReceipt, SignedPrediction } from "@/shared/types";
import { consensusBefore, createCommitmentService, type PredictionRecord, type PredictionStore } from "@/modules/web3/commitment";
import { encodeHcsEvent, type HcsEventInput } from "@/modules/web3/hedera/events";
import { HcsProofError } from "@/modules/web3/hedera/mirror";
import type { HcsPublisher, PublishResult } from "@/modules/web3/hedera/publisher";
import { fixtureCommitmentVector, fixtureSignedPrediction } from "../fixtures/contracts";

// The service only accepts LIVE provenance, so the shared fixture is relabelled
// here for the test. This relabelling exists only inside this test file.
const live: SignedPrediction = {
  ...fixtureSignedPrediction,
  prediction: { ...fixtureSignedPrediction.prediction, provenance: "LIVE", agent: { ...fixtureSignedPrediction.prediction.agent, provenance: "LIVE" } },
};
const DEADLINE = Date.parse(live.prediction.commitDeadline);
const END = Date.parse(live.prediction.observationEnd);
const SALT = fixtureCommitmentVector.salt;
const ON_TIME = `${DEADLINE / 1000 - 60}.000000001`;

function memoryStore(): PredictionStore & { records: Map<string, PredictionRecord> } {
  const records = new Map<string, PredictionRecord>();
  return {
    records,
    async get(id) { const record = records.get(id); return record ? structuredClone(record) : null; },
    async insert(record) { if (records.has(record.predictionId)) return false; records.set(record.predictionId, structuredClone(record)); return true; },
    async transition(id, from, patch) {
      const record = records.get(id);
      if (!record || !from.includes(record.status)) return false;
      Object.assign(record, structuredClone(patch));
      return true;
    },
  };
}

function receiptFor(input: HcsEventInput, consensusTimestamp = ON_TIME, sequenceNumber = "1"): CommitmentReceipt {
  return {
    eventId: input.eventId, eventType: input.eventType, topicId: "0.0.11750180", sequenceNumber, consensusTimestamp,
    transactionId: "0.0.11749638@1764929000.000000001", messageHash: encodeHcsEvent(input).messageHash, state: "VERIFIED", provenance: "LIVE",
  };
}

function harness(options: { consensus?: string; pending?: boolean; clock?: number } = {}) {
  let clock = options.clock ?? DEADLINE - 120_000;
  const store = memoryStore();
  const published: HcsEventInput[] = [];
  const publish = vi.fn(async (input: HcsEventInput): Promise<PublishResult> => {
    published.push(input);
    if (input.eventType === "PREDICTION_COMMITTED") {
      // The private payload and salt must already be durable before anything is published.
      expect(store.records.get(input.predictionId!)).toMatchObject({ salt: SALT, status: expect.stringMatching(/PRIVATE_PENDING|COMMIT_SUBMITTED/) });
    }
    if (options.pending) return { status: "PENDING", eventId: input.eventId, transactionId: "0.0.11749638@1764929000.000000001", reason: "NOT_INDEXED" };
    return { status: "VERIFIED", receipt: receiptFor(input, options.consensus) };
  });
  const publisher = { publish, reconcile: vi.fn() } as unknown as HcsPublisher;
  const readProof = vi.fn(async (expected: { transactionId: string; topicId: string; message: string }) => {
    const committed = store.records.get(live.prediction.predictionId)!;
    const event = encodeHcsEvent({ eventType: "PREDICTION_COMMITTED", eventId: committed.commitEventId, predictionId: committed.predictionId, investigationId: committed.investigationId, agent: committed.agent, digest: committed.commitmentHash });
    if (expected.message !== event.message) throw new HcsProofError("INVALID_PROOF");
    return { status: "VERIFIED" as const, provenance: "LIVE" as const, network: "hedera-testnet" as const, topicId: expected.topicId, transactionId: expected.transactionId,
      payerAccountId: "0.0.11749638", sequenceNumber: "1", consensusTimestamp: options.consensus ?? ON_TIME, messageHash: event.messageHash, chargedFeeTinybars: "476282" };
  });
  const randomSalt = vi.fn(() => SALT);
  const service = createCommitmentService({ store, publisher, readProof, now: () => clock, randomSalt });
  return { service, store, published, publish, readProof, randomSalt, setClock: (ms: number) => { clock = ms; } };
}

describe("WEB-02 prediction commitment", () => {
  it("stores the private forecast first and publishes only the shared commitment hash", async () => {
    const h = harness();
    const receipt = await h.service.commitPrediction(live);
    const expectedHash = computePredictionCommitmentHash(live, SALT);
    expect(h.published).toEqual([{ eventType: "PREDICTION_COMMITTED", eventId: "prediction-committed:pred_test_01", predictionId: "pred_test_01",
      investigationId: live.prediction.investigationId, agent: "market.aura-test.eth", digest: expectedHash }]);
    expect(JSON.stringify(h.published)).not.toContain(SALT);
    expect(JSON.stringify(h.published)).not.toContain(live.signature);
    expect(receipt).toMatchObject({ state: "VERIFIED", consensusTimestamp: ON_TIME });
    expect(h.store.records.get("pred_test_01")).toMatchObject({ status: "COMMITTED", commitmentHash: expectedHash, dueAt: live.prediction.observationEnd });
  });

  it("matches the shared canonical commitment vector", () => {
    expect(computePredictionCommitmentHash(fixtureCommitmentVector.signedPrediction, SALT)).toBe(fixtureCommitmentVector.expectedCommitmentHash);
  });

  it("rejects fixture provenance at runtime", async () => {
    const h = harness();
    await expect(h.service.commitPrediction(fixtureSignedPrediction)).rejects.toMatchObject({ code: "NON_LIVE" });
    await expect(h.service.commitPrediction({ ...live, prediction: { ...live.prediction, agent: fixtureSignedPrediction.prediction.agent } })).rejects.toMatchObject({ code: "NON_LIVE" });
    expect(h.store.records.size).toBe(0);
  });

  it("refuses to start a commitment at or after its deadline", async () => {
    const h = harness({ clock: DEADLINE });
    await expect(h.service.commitPrediction(live)).rejects.toMatchObject({ code: "DEADLINE_PASSED" });
    expect(h.store.records.size).toBe(0);
    expect(h.publish).not.toHaveBeenCalled();
  });

  it.each([
    { commitDeadline: "2026-12-05T10:06:00.000Z" },
    { observationEnd: "2026-12-05T10:05:00.000Z" },
  ])("rejects inconsistent forecast timing %j", async patch => {
    const h = harness();
    await expect(h.service.commitPrediction({ ...live, prediction: { ...live.prediction, ...patch } })).rejects.toMatchObject({ code: "INVALID_PREDICTION" });
  });

  it("resumes a pending commitment with the stored salt instead of re-randomizing", async () => {
    const pending = harness({ pending: true });
    await expect(pending.service.commitPrediction(live)).rejects.toMatchObject({ code: "PENDING" });
    expect(pending.store.records.get("pred_test_01")?.status).toBe("COMMIT_SUBMITTED");
    await expect(pending.service.commitPrediction(live)).rejects.toMatchObject({ code: "PENDING" });
    expect(pending.randomSalt).toHaveBeenCalledTimes(1);
    expect(new Set(pending.published.map(event => event.digest)).size).toBe(1);
  });

  it("returns the stored receipt for a repeated committed forecast", async () => {
    const h = harness();
    const first = await h.service.commitPrediction(live);
    await expect(h.service.commitPrediction(live)).resolves.toEqual(first);
    expect(h.publish).toHaveBeenCalledTimes(1);
  });

  it("rejects a different forecast under an existing prediction ID", async () => {
    const h = harness();
    await h.service.commitPrediction(live);
    await expect(h.service.commitPrediction({ ...live, prediction: { ...live.prediction, pBps: 7600 } })).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("marks a commitment that reached consensus too late as invalid, never backdated", async () => {
    const h = harness({ consensus: `${DEADLINE / 1000}.000000000` });
    await expect(h.service.commitPrediction(live)).rejects.toMatchObject({ code: "LATE_COMMIT" });
    expect(h.store.records.get("pred_test_01")).toMatchObject({ status: "INVALID", invalidReason: "LATE_COMMIT" });
  });

  it("compares consensus time at nanosecond precision", () => {
    const iso = "2026-12-05T10:05:00.000Z";
    const seconds = Date.parse(iso) / 1000;
    expect(consensusBefore(`${seconds - 1}.999999999`, iso)).toBe(true);
    expect(consensusBefore(`${seconds}.000000000`, iso)).toBe(false);
    expect(consensusBefore(`${seconds}.000000001`, iso)).toBe(false);
    expect(consensusBefore("1700000000.1", iso)).toBe(false);
    expect(consensusBefore(`${seconds - 1}.000000000`, "not a date")).toBe(false);
  });
});

describe("WEB-02 prediction reveal", () => {
  it("does not reveal before the observation window ends", async () => {
    const h = harness();
    await h.service.commitPrediction(live);
    h.setClock(END - 1);
    await expect(h.service.revealPrediction("pred_test_01")).rejects.toMatchObject({ code: "REVEAL_TOO_EARLY" });
    expect(h.readProof).not.toHaveBeenCalled();
  });

  it("re-derives the hash, re-checks HCS and anchors the public reveal", async () => {
    const h = harness();
    await h.service.commitPrediction(live);
    h.setClock(END);
    const result = await h.service.revealPrediction("pred_test_01");
    expect(result).toMatchObject({ hashMatches: true, timestampValid: true, signatureValid: null, finalStatus: "PENDING", salt: SALT, provenance: "LIVE" });
    expect(result.revealedPayload).toEqual(live);
    expect(h.store.records.get("pred_test_01")).toMatchObject({ status: "REVEALED", reveal: { eventId: "prediction-revealed:pred_test_01" } });
    expect(h.published.at(-1)).toMatchObject({ eventType: "PREDICTION_REVEALED", refs: ["prediction-committed:pred_test_01"] });
  });

  it.each([
    ["salt", (record: PredictionRecord) => { record.salt = "f".repeat(64); }],
    ["payload", (record: PredictionRecord) => { record.signedPrediction.prediction.pBps = 9999; }],
  ])("reports a tampered stored %s as invalid", async (_label, tamper) => {
    const h = harness();
    await h.service.commitPrediction(live);
    tamper(h.store.records.get("pred_test_01")!);
    h.setClock(END);
    const result = await h.service.revealPrediction("pred_test_01");
    expect(result).toMatchObject({ hashMatches: false, finalStatus: "INVALID" });
    expect(h.published.some(event => event.eventType === "PREDICTION_REVEALED")).toBe(false);
  });

  it("reports unavailable HCS evidence as invalid rather than verified", async () => {
    const h = harness();
    await h.service.commitPrediction(live);
    h.readProof.mockRejectedValueOnce(new HcsProofError("UNAVAILABLE"));
    h.setClock(END);
    await expect(h.service.revealPrediction("pred_test_01")).resolves.toMatchObject({ hashMatches: false, finalStatus: "INVALID" });
  });

  it("still reveals a late commitment so it counts toward coverage, as invalid", async () => {
    const h = harness({ consensus: `${DEADLINE / 1000 + 1}.000000000` });
    await expect(h.service.commitPrediction(live)).rejects.toMatchObject({ code: "LATE_COMMIT" });
    h.setClock(END);
    await expect(h.service.revealPrediction("pred_test_01")).resolves.toMatchObject({ timestampValid: false, finalStatus: "INVALID" });
  });
});
