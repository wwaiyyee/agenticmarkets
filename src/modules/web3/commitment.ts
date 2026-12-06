import { randomBytes } from "node:crypto";
import { canonicalizeJson, computePredictionCommitmentHash, sha256Hex } from "@/shared/canonical";
import { SignedPredictionSchema } from "@/shared/schemas";
import type { CommitmentReceipt, SignedPrediction, VerificationResult } from "@/shared/types";
import { encodeHcsEvent, type HcsEventInput } from "./hedera/events";
import type { readHcsMessageProof } from "./hedera/mirror";
import type { HcsPublisher } from "./hedera/publisher";

export const REVEAL_DOMAIN = "AURA_REVEAL_V1" as const;

export type PredictionRecord = {
  predictionId: string;
  investigationId: string;
  agent: string;
  /** Private until observationEnd: never returned before reveal. */
  signedPrediction: SignedPrediction;
  /** Private until observationEnd. 32 random bytes, lowercase hex. */
  salt: string;
  commitmentHash: string;
  commitEventId: string;
  status: "PRIVATE_PENDING" | "COMMIT_SUBMITTED" | "COMMITTED" | "INVALID" | "REVEALED";
  invalidReason?: "LATE_COMMIT";
  commitDeadline: string;
  observationStart: string;
  dueAt: string;
  receipt?: CommitmentReceipt;
  reveal?: { bundleHash: string; revealedAt: string; eventId: string };
  createdAt: string;
  updatedAt: string;
};

export interface PredictionStore {
  get(predictionId: string): Promise<PredictionRecord | null>;
  /** Returns false when the predictionId already exists. */
  insert(record: PredictionRecord): Promise<boolean>;
  /** Conditional transition from one of `from`; returns false when the record moved on. */
  transition(predictionId: string, from: PredictionRecord["status"][], patch: Partial<PredictionRecord>): Promise<boolean>;
}

export class CommitmentError extends Error {
  readonly code: "INVALID_PREDICTION" | "NON_LIVE" | "DEADLINE_PASSED" | "CONFLICT" | "PENDING" | "LATE_COMMIT" | "NOT_FOUND" | "REVEAL_TOO_EARLY" | "NOT_COMMITTED";
  constructor(code: CommitmentError["code"]) {
    super(`Prediction commitment ${code.toLowerCase().replaceAll("_", " ")}`);
    this.name = "CommitmentError";
    this.code = code;
  }
}

/** Nanosecond comparison: HCS consensus "seconds.nanos" strictly before an ISO-8601 instant. */
export function consensusBefore(consensusTimestamp: string, iso: string): boolean {
  const match = /^(\d+)\.(\d{9})$/.exec(consensusTimestamp);
  const ms = Date.parse(iso);
  if (!match || Number.isNaN(ms)) return false;
  return BigInt(match[1]) * 1_000_000_000n + BigInt(match[2]) < BigInt(ms) * 1_000_000n;
}

export type CommitmentDeps = {
  store: PredictionStore;
  publisher: HcsPublisher;
  readProof: typeof readHcsMessageProof;
  now?: () => number;
  randomSalt?: () => string;
};

export function createCommitmentService(deps: CommitmentDeps) {
  const now = deps.now ?? Date.now;
  const randomSalt = deps.randomSalt ?? (() => randomBytes(32).toString("hex"));
  const iso = () => new Date(now()).toISOString();

  function commitEvent(record: Pick<PredictionRecord, "predictionId" | "investigationId" | "agent" | "commitmentHash" | "commitEventId">): HcsEventInput {
    // Public metadata only: the forecast, its signature and the salt stay private.
    return {
      eventType: "PREDICTION_COMMITTED", eventId: record.commitEventId, predictionId: record.predictionId,
      investigationId: record.investigationId, agent: record.agent, digest: record.commitmentHash,
    };
  }

  async function settle(record: PredictionRecord, receipt: CommitmentReceipt): Promise<CommitmentReceipt> {
    // Must predate both the commit deadline and the observation window; never backdated.
    const onTime = consensusBefore(receipt.consensusTimestamp, record.commitDeadline) &&
      consensusBefore(receipt.consensusTimestamp, record.observationStart);
    if (!onTime) {
      await deps.store.transition(record.predictionId, ["PRIVATE_PENDING", "COMMIT_SUBMITTED"], {
        status: "INVALID", invalidReason: "LATE_COMMIT", receipt, updatedAt: iso(),
      });
      throw new CommitmentError("LATE_COMMIT");
    }
    await deps.store.transition(record.predictionId, ["PRIVATE_PENDING", "COMMIT_SUBMITTED"], { status: "COMMITTED", receipt, updatedAt: iso() });
    return receipt;
  }

  async function publishCommit(record: PredictionRecord): Promise<CommitmentReceipt> {
    const result = await deps.publisher.publish(commitEvent(record));
    if (result.status === "PENDING") {
      await deps.store.transition(record.predictionId, ["PRIVATE_PENDING"], { status: "COMMIT_SUBMITTED", updatedAt: iso() });
      throw new CommitmentError("PENDING");
    }
    return settle(record, result.receipt);
  }

  async function resume(record: PredictionRecord): Promise<CommitmentReceipt> {
    if (record.status === "COMMITTED" && record.receipt) return record.receipt;
    if (record.status === "INVALID") throw new CommitmentError("LATE_COMMIT");
    if (record.status === "REVEALED") throw new CommitmentError("CONFLICT");
    return publishCommit(record);
  }

  return {
    /**
     * Persist the private signed forecast and salt FIRST, then publish only the
     * commitment hash. Repeating the call resumes with the stored salt; it never
     * re-randomizes a commitment that may already be on HCS.
     */
    async commitPrediction(input: SignedPrediction): Promise<CommitmentReceipt> {
      const parsed = SignedPredictionSchema.safeParse(input);
      if (!parsed.success) throw new CommitmentError("INVALID_PREDICTION");
      const signed = parsed.data;
      const { prediction } = signed;
      if (prediction.provenance !== "LIVE" || prediction.agent.provenance !== "LIVE") throw new CommitmentError("NON_LIVE");
      const deadline = Date.parse(prediction.commitDeadline);
      const start = Date.parse(prediction.observationStart);
      const end = Date.parse(prediction.observationEnd);
      if (!(deadline <= start && start < end)) throw new CommitmentError("INVALID_PREDICTION");

      const existing = await deps.store.get(prediction.predictionId);
      if (existing) {
        if (canonicalizeJson(existing.signedPrediction) !== canonicalizeJson(signed)) throw new CommitmentError("CONFLICT");
        return resume(existing);
      }
      if (now() >= deadline) throw new CommitmentError("DEADLINE_PASSED");

      const salt = randomSalt();
      const timestamp = iso();
      const record: PredictionRecord = {
        predictionId: prediction.predictionId, investigationId: prediction.investigationId, agent: prediction.agent.ensName,
        signedPrediction: signed, salt, commitmentHash: computePredictionCommitmentHash(signed, salt),
        commitEventId: `prediction-committed:${prediction.predictionId}`, status: "PRIVATE_PENDING",
        commitDeadline: prediction.commitDeadline, observationStart: prediction.observationStart, dueAt: prediction.observationEnd,
        createdAt: timestamp, updatedAt: timestamp,
      };
      // Validate the public event before storing anything, so a bad ID never strands a record.
      encodeHcsEvent(commitEvent(record));
      if (!await deps.store.insert(record)) {
        const raced = await deps.store.get(record.predictionId);
        if (!raced || canonicalizeJson(raced.signedPrediction) !== canonicalizeJson(signed)) throw new CommitmentError("CONFLICT");
        return resume(raced);
      }
      return publishCommit(record);
    },

    /**
     * After the observation window ends, re-derive the commitment from the stored payload
     * and salt and re-check it against the exact HCS message. ENS signature verification is
     * Person 1's step, so signatureValid stays null and a passing reveal reports PENDING.
     */
    async revealPrediction(predictionId: string): Promise<VerificationResult> {
      const record = await deps.store.get(predictionId);
      if (!record) throw new CommitmentError("NOT_FOUND");
      if (now() < Date.parse(record.dueAt)) throw new CommitmentError("REVEAL_TOO_EARLY");
      if (!record.receipt) throw new CommitmentError("NOT_COMMITTED");

      const reasons: string[] = [];
      const recomputed = computePredictionCommitmentHash(record.signedPrediction, record.salt);
      const event = encodeHcsEvent(commitEvent(record));
      let hashMatches = recomputed === record.commitmentHash;
      if (!hashMatches) reasons.push("Recomputed commitment does not match the stored commitment.");
      try {
        const proof = await deps.readProof({ transactionId: record.receipt.transactionId, topicId: record.receipt.topicId, message: event.message });
        if (proof.consensusTimestamp !== record.receipt.consensusTimestamp || proof.sequenceNumber !== record.receipt.sequenceNumber) {
          hashMatches = false;
          reasons.push("HCS evidence does not match the stored receipt.");
        }
      } catch {
        hashMatches = false;
        reasons.push("The HCS commitment message could not be re-verified on the mirror.");
      }
      const timestampValid = consensusBefore(record.receipt.consensusTimestamp, record.commitDeadline) &&
        consensusBefore(record.receipt.consensusTimestamp, record.observationStart);
      if (!timestampValid) reasons.push("Commitment consensus time is not before the commit deadline and observation start.");
      if (hashMatches && timestampValid) reasons.push("Hash and timing verified; historical ENS signature check is pending.");

      if (hashMatches && record.status === "COMMITTED") {
        const bundle = { domain: REVEAL_DOMAIN, predictionId, signedPrediction: record.signedPrediction, salt: record.salt, commitmentHash: record.commitmentHash, commitEventId: record.commitEventId };
        const bundleHash = sha256Hex(canonicalizeJson(bundle));
        const eventId = `prediction-revealed:${predictionId}`;
        await deps.store.transition(predictionId, ["COMMITTED"], { status: "REVEALED", reveal: { bundleHash, revealedAt: iso(), eventId }, updatedAt: iso() });
        // Anchoring the reveal is separate evidence; a pending anchor does not undo the reveal.
        await deps.publisher.publish({ eventType: "PREDICTION_REVEALED", eventId, predictionId, investigationId: record.investigationId, digest: bundleHash, refs: [record.commitEventId] })
          .catch(() => undefined);
      }

      return {
        predictionId,
        revealedPayload: record.signedPrediction,
        salt: record.salt,
        commitmentReceipt: record.receipt,
        hashMatches,
        signatureValid: null,
        timestampValid,
        finalStatus: hashMatches && timestampValid ? "PENDING" : "INVALID",
        reasons,
        provenance: "LIVE",
      };
    },
  };
}

export type CommitmentService = ReturnType<typeof createCommitmentService>;
