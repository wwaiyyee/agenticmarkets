import type { CommitmentReceipt } from "@/shared/types";
import { encodeHcsEvent, type HcsEventInput } from "./events";
import { HcsProofError, type readHcsMessageProof } from "./mirror";

/** Every HCS transaction this module builds is valid for exactly this long. */
export const HCS_TX_VALID_SECONDS = 120;
/** After validity ends, wait this long for mirror indexing before treating an attempt as never executed. */
export const HCS_ATTEMPT_EXPIRY_MARGIN_MS = 15 * 60 * 1000;
export const HCS_MAX_ATTEMPTS = 3;

export type AuditAttempt = { transactionId: string; reservedAt: string };

export type AuditEventRecord = {
  eventId: string;
  eventType: HcsEventInput["eventType"];
  topicId: string;
  message: string;
  messageHash: string;
  state: "RESERVED" | "SUBMITTED" | "VERIFIED";
  attempts: AuditAttempt[];
  transactionId?: string;
  sequenceNumber?: string;
  consensusTimestamp?: string;
  chargedFeeTinybars?: string;
  createdAt: string;
  updatedAt: string;
};

export type VerifiedProof = Pick<Required<AuditEventRecord>, "transactionId" | "sequenceNumber" | "consensusTimestamp" | "chargedFeeTinybars">;

/** Durable outbox. Implementations must make insert and addAttempt atomic. */
export interface AuditEventStore {
  get(eventId: string): Promise<AuditEventRecord | null>;
  /** Returns false when the eventId already exists. */
  insert(record: AuditEventRecord): Promise<boolean>;
  /** Compare-and-set on the current attempt count; returns false if another caller won. */
  addAttempt(eventId: string, expectedAttempts: number, attempt: AuditAttempt): Promise<boolean>;
  markSubmitted(eventId: string, transactionId: string): Promise<void>;
  markVerified(eventId: string, proof: VerifiedProof): Promise<void>;
}

export interface HcsSubmitter {
  newTransactionId(): string;
  /** Sign and send exactly once. Throwing means the outcome is unknown, not that it failed. */
  submit(params: { topicId: string; message: string; transactionId: string }): Promise<void>;
}

export type PublishResult =
  | { status: "VERIFIED"; receipt: CommitmentReceipt }
  | { status: "PENDING"; eventId: string; transactionId: string; reason: "NOT_INDEXED" | "UNAVAILABLE" };

export class HcsPublishError extends Error {
  readonly code: "EVENT_CONFLICT" | "INVALID_PROOF" | "ATTEMPTS_EXHAUSTED";
  constructor(code: HcsPublishError["code"]) {
    super(`HCS publish ${code.toLowerCase().replaceAll("_", " ")}`);
    this.name = "HcsPublishError";
    this.code = code;
  }
}

export type PublisherDeps = {
  topicId: string;
  store: AuditEventStore;
  submitter: HcsSubmitter;
  readProof: typeof readHcsMessageProof;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Free mirror re-reads after a submission; total wait bounds request latency. */
  verifyDelaysMs?: number[];
};

function validStartMs(transactionId: string): number {
  const seconds = transactionId.split("@")[1]?.split(".")[0];
  if (!seconds || !/^\d+$/.test(seconds)) throw new HcsPublishError("INVALID_PROOF");
  return Number(seconds) * 1000;
}

function storedProof(record: AuditEventRecord): VerifiedProof {
  const { transactionId, sequenceNumber, consensusTimestamp, chargedFeeTinybars } = record;
  if (!transactionId || !sequenceNumber || !consensusTimestamp || !chargedFeeTinybars) throw new HcsPublishError("INVALID_PROOF");
  return { transactionId, sequenceNumber, consensusTimestamp, chargedFeeTinybars };
}

function toReceipt(record: AuditEventRecord, proof: VerifiedProof): CommitmentReceipt {
  return {
    eventId: record.eventId,
    eventType: record.eventType,
    topicId: record.topicId,
    sequenceNumber: proof.sequenceNumber,
    consensusTimestamp: proof.consensusTimestamp,
    transactionId: proof.transactionId,
    messageHash: record.messageHash,
    state: "VERIFIED",
    provenance: "LIVE",
  };
}

export function createHcsPublisher(deps: PublisherDeps) {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const verifyDelaysMs = deps.verifyDelaysMs ?? [1500, 2500, 4000, 6000];

  type AttemptOutcome = { kind: "VERIFIED"; proof: VerifiedProof } | { kind: "NOT_INDEXED" | "UNAVAILABLE" | "FAILED" };

  async function checkAttempt(record: AuditEventRecord, transactionId: string): Promise<AttemptOutcome> {
    try {
      const proof = await deps.readProof({ transactionId, topicId: record.topicId, message: record.message });
      if (proof.messageHash !== record.messageHash) throw new HcsPublishError("INVALID_PROOF");
      return { kind: "VERIFIED", proof };
    } catch (error) {
      if (error instanceof HcsProofError) {
        if (error.code === "NOT_INDEXED") return { kind: "NOT_INDEXED" };
        if (error.code === "UNAVAILABLE") return { kind: "UNAVAILABLE" };
        // A definitive non-success (e.g. insufficient fee) never consumed the message.
        if (error.code === "TRANSACTION_NOT_SUCCESSFUL") return { kind: "FAILED" };
      }
      // Mismatched evidence needs a human, never an automatic resubmission.
      throw new HcsPublishError("INVALID_PROOF");
    }
  }

  async function finishVerified(record: AuditEventRecord, proof: VerifiedProof): Promise<PublishResult> {
    const verified = {
      transactionId: proof.transactionId, sequenceNumber: proof.sequenceNumber,
      consensusTimestamp: proof.consensusTimestamp, chargedFeeTinybars: proof.chargedFeeTinybars,
    };
    await deps.store.markVerified(record.eventId, verified);
    return { status: "VERIFIED", receipt: toReceipt(record, verified) };
  }

  /** Read every attempt (earliest first, so the earliest consensus wins). No submission. */
  async function inspect(record: AuditEventRecord) {
    const outcomes: AttemptOutcome[] = [];
    for (const attempt of record.attempts) {
      const outcome = await checkAttempt(record, attempt.transactionId);
      if (outcome.kind === "VERIFIED") return { verified: outcome.proof, outcomes };
      outcomes.push(outcome);
    }
    return { verified: null, outcomes };
  }

  function attemptIsDead(attempt: AuditAttempt, outcome: AttemptOutcome): boolean {
    if (outcome.kind === "FAILED") return true;
    return outcome.kind === "NOT_INDEXED" &&
      now() > validStartMs(attempt.transactionId) + HCS_TX_VALID_SECONDS * 1000 + HCS_ATTEMPT_EXPIRY_MARGIN_MS;
  }

  async function submitAttempt(record: AuditEventRecord, transactionId: string): Promise<void> {
    try {
      await deps.submitter.submit({ topicId: record.topicId, message: record.message, transactionId });
      await deps.store.markSubmitted(record.eventId, transactionId);
    } catch {
      // Unknown outcome: the reservation already blocks a duplicate; reconcile decides later.
    }
  }

  async function verifyWithBackoff(record: AuditEventRecord, transactionId: string): Promise<PublishResult> {
    let last: AttemptOutcome = { kind: "NOT_INDEXED" };
    for (const delay of verifyDelaysMs) {
      await sleep(delay);
      last = await checkAttempt(record, transactionId);
      if (last.kind === "VERIFIED") return finishVerified(record, last.proof);
      if (last.kind !== "NOT_INDEXED") break;
    }
    if (last.kind === "FAILED") return reconcileRecord(record);
    return { status: "PENDING", eventId: record.eventId, transactionId, reason: last.kind === "UNAVAILABLE" ? "UNAVAILABLE" : "NOT_INDEXED" };
  }

  async function reconcileRecord(record: AuditEventRecord): Promise<PublishResult> {
    const { verified, outcomes } = await inspect(record);
    if (verified) return finishVerified(record, verified);
    const latest = record.attempts[record.attempts.length - 1];
    const allDead = record.attempts.every((attempt, index) => attemptIsDead(attempt, outcomes[index]));
    if (!allDead) {
      const reason = outcomes.some(outcome => outcome.kind === "UNAVAILABLE") ? "UNAVAILABLE" : "NOT_INDEXED";
      return { status: "PENDING", eventId: record.eventId, transactionId: latest.transactionId, reason };
    }
    if (record.attempts.length >= HCS_MAX_ATTEMPTS) throw new HcsPublishError("ATTEMPTS_EXHAUSTED");
    const attempt = { transactionId: deps.submitter.newTransactionId(), reservedAt: new Date(now()).toISOString() };
    if (!await deps.store.addAttempt(record.eventId, record.attempts.length, attempt)) {
      const current = await deps.store.get(record.eventId);
      if (!current) throw new HcsPublishError("INVALID_PROOF");
      return reconcileRecord(current);
    }
    const next = { ...record, attempts: [...record.attempts, attempt] };
    await submitAttempt(next, attempt.transactionId);
    return verifyWithBackoff(next, attempt.transactionId);
  }

  function assertSameEvent(existing: AuditEventRecord, message: string, messageHash: string) {
    if (existing.topicId !== deps.topicId || existing.message !== message || existing.messageHash !== messageHash) {
      throw new HcsPublishError("EVENT_CONFLICT");
    }
  }

  return {
    /** Publish a logical event once. Repeating the same event reconciles; it never re-sends blindly. */
    async publish(input: HcsEventInput): Promise<PublishResult> {
      const { message, messageHash } = encodeHcsEvent(input);
      const existing = await deps.store.get(input.eventId);
      if (existing) {
        assertSameEvent(existing, message, messageHash);
        if (existing.state === "VERIFIED") return { status: "VERIFIED", receipt: toReceipt(existing, storedProof(existing)) };
        return reconcileRecord(existing);
      }
      const timestamp = new Date(now()).toISOString();
      const attempt = { transactionId: deps.submitter.newTransactionId(), reservedAt: timestamp };
      const record: AuditEventRecord = {
        eventId: input.eventId, eventType: input.eventType, topicId: deps.topicId, message, messageHash,
        state: "RESERVED", attempts: [attempt], createdAt: timestamp, updatedAt: timestamp,
      };
      if (!await deps.store.insert(record)) {
        const raced = await deps.store.get(input.eventId);
        if (!raced) throw new HcsPublishError("INVALID_PROOF");
        assertSameEvent(raced, message, messageHash);
        return reconcileRecord(raced);
      }
      await submitAttempt(record, attempt.transactionId);
      return verifyWithBackoff(record, attempt.transactionId);
    },

    /** Read-only unless every earlier attempt is provably dead. */
    async reconcile(eventId: string): Promise<PublishResult> {
      const record = await deps.store.get(eventId);
      if (!record) throw new HcsPublishError("INVALID_PROOF");
      if (record.state === "VERIFIED") return { status: "VERIFIED", receipt: toReceipt(record, storedProof(record)) };
      return reconcileRecord(record);
    },
  };
}

export type HcsPublisher = ReturnType<typeof createHcsPublisher>;
