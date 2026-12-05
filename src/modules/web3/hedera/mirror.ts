import { createHash } from "node:crypto";
import { z } from "zod";

export const HCS_TESTNET_MIRROR = "https://testnet.mirrornode.hedera.com";
const EntityId = z.string().regex(/^0\.0\.[1-9]\d{0,18}$/);
const Timestamp = z.string().regex(/^(0|[1-9]\d{0,18})\.\d{9}$/);
const TransactionId = z.string().regex(/^0\.0\.[1-9]\d{0,18}@(?:0|[1-9]\d{0,18})\.\d{9}$/);
const Sequence = z.string().regex(/^[1-9]\d{0,18}$/);
const TransactionResponse = z.object({ transactions: z.array(z.object({
  transaction_id: z.string(), name: z.string(), result: z.string(),
  nonce: z.number().int(), scheduled: z.boolean(), entity_id: EntityId.nullable(),
  consensus_timestamp: Timestamp, charged_tx_fee: z.number().int().nonnegative().safe(),
})).max(100) });
const Message = z.object({
  topic_id: EntityId, payer_account_id: EntityId, consensus_timestamp: Timestamp,
  sequence_number: z.number().int().positive().safe(), message: z.string().max(1368),
  chunk_info: z.object({
    number: z.literal(1), total: z.literal(1),
    initial_transaction_id: z.object({
      account_id: EntityId, transaction_valid_start: Timestamp,
      nonce: z.literal(0).nullable().optional(), scheduled: z.literal(false).nullable().optional(),
    }),
  }).nullable().optional(),
});
const Expectation = z.object({
  transactionId: TransactionId, topicId: EntityId,
  message: z.string().min(1).refine(value => Buffer.byteLength(value, "utf8") <= 1024),
  sequenceNumber: Sequence.optional(),
}).strict();

export class HcsProofError extends Error {
  constructor(readonly code: "NOT_INDEXED" | "UNAVAILABLE" | "INVALID_PROOF" | "TRANSACTION_NOT_SUCCESSFUL") {
    super(`HCS proof ${code.toLowerCase().replaceAll("_", " ")}`);
    this.name = "HcsProofError";
  }
}

async function readJson(path: string, fetchFn: typeof fetch): Promise<unknown> {
  try {
    const response = await fetchFn(`${HCS_TESTNET_MIRROR}${path}`, {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (response.status === 404) throw new HcsProofError("NOT_INDEXED");
    if (!response.ok) throw new HcsProofError("UNAVAILABLE");
    return await response.json();
  } catch (error) {
    if (error instanceof HcsProofError) throw error;
    throw new HcsProofError("UNAVAILABLE");
  }
}

/** Native non-scheduled top-level HCS transactions only. No paid queries or retries. */
export async function readHcsTransaction(
  transactionId: string,
  name: "CONSENSUSCREATETOPIC" | "CONSENSUSSUBMITMESSAGE",
  fetchFn: typeof fetch = fetch,
) {
  if (!TransactionId.safeParse(transactionId).success) throw new HcsProofError("INVALID_PROOF");
  const [payer, start] = transactionId.split("@");
  const mirrorId = `${payer}-${start.replace(".", "-")}`;
  const response = TransactionResponse.safeParse(await readJson(`/api/v1/transactions/${mirrorId}?nonce=0&scheduled=false`, fetchFn));
  if (!response.success) throw new HcsProofError("INVALID_PROOF");
  const records = response.data.transactions;
  if (records.length === 0) throw new HcsProofError("NOT_INDEXED");
  if (records.some(record => record.transaction_id !== mirrorId || record.nonce !== 0 || record.scheduled || record.name !== name)) {
    throw new HcsProofError("INVALID_PROOF");
  }
  // Duplicate attempts may be indexed beside the original. Only the one successful
  // transaction is evidence; multiple successes or an unrelated record are invalid.
  const successes = records.filter(record => record.result === "SUCCESS");
  if (successes.length === 0) throw new HcsProofError("TRANSACTION_NOT_SUCCESSFUL");
  if (successes.length !== 1 || successes[0].entity_id === null ||
      records.some(record => record.result !== "SUCCESS" && record.result !== "DUPLICATE_TRANSACTION")) {
    throw new HcsProofError("INVALID_PROOF");
  }
  return {
    transactionId, payerAccountId: payer, entityId: successes[0].entity_id,
    consensusTimestamp: successes[0].consensus_timestamp,
    chargedFeeTinybars: String(successes[0].charged_tx_fee),
  };
}

/** Exact public message evidence. This alone never authorizes a trade. */
export async function readHcsMessageProof(expected: z.input<typeof Expectation>, fetchFn: typeof fetch = fetch) {
  const input = Expectation.safeParse(expected);
  if (!input.success) throw new HcsProofError("INVALID_PROOF");
  const { transactionId, topicId, message, sequenceNumber } = input.data;
  const transaction = await readHcsTransaction(transactionId, "CONSENSUSSUBMITMESSAGE", fetchFn);
  if (transaction.entityId !== topicId) throw new HcsProofError("INVALID_PROOF");
  const response = Message.safeParse(await readJson(`/api/v1/topics/messages/${transaction.consensusTimestamp}`, fetchFn));
  if (!response.success) throw new HcsProofError("INVALID_PROOF");
  const observed = response.data;
  const chunk = observed.chunk_info;
  if (observed.topic_id !== topicId || observed.payer_account_id !== transaction.payerAccountId ||
      observed.consensus_timestamp !== transaction.consensusTimestamp ||
      observed.message !== Buffer.from(message, "utf8").toString("base64") ||
      (sequenceNumber !== undefined && String(observed.sequence_number) !== sequenceNumber) ||
      (chunk && (chunk.initial_transaction_id.account_id !== transaction.payerAccountId ||
        chunk.initial_transaction_id.transaction_valid_start !== transactionId.split("@")[1]))) {
    throw new HcsProofError("INVALID_PROOF");
  }
  return {
    status: "VERIFIED" as const, provenance: "LIVE" as const, network: "hedera-testnet" as const,
    topicId, transactionId, payerAccountId: transaction.payerAccountId,
    sequenceNumber: String(observed.sequence_number), consensusTimestamp: observed.consensus_timestamp,
    messageHash: createHash("sha256").update(message, "utf8").digest("hex"),
    chargedFeeTinybars: transaction.chargedFeeTinybars,
  };
}
