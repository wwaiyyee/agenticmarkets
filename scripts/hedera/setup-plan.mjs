import { createHash } from "node:crypto";
import canonicalize from "canonicalize";
import { Client, Hbar, PublicKey, TopicCreateTransaction, TopicMessageSubmitTransaction, TransactionId } from "@hiero-ledger/sdk";
import { z } from "zod";

export const SetupPlan = z.object({
  version: z.literal(1), network: z.literal("hedera-testnet"),
  operationId: z.string().uuid(), payerAccountId: z.string().regex(/^0\.0\.[1-9]\d{0,18}$/),
  publicKey: z.string().regex(/^(02|03)[a-f0-9]{64}$/),
  createMaxFeeTinybars: z.literal("200000000"), messageMaxFeeTinybars: z.literal("100000000"),
  autoRenewPeriodSeconds: z.literal(7776000),
}).strict();

/** @param {string} payerAccountId @param {string} publicKey @param {string} operationId */
export function makeSetupPlan(payerAccountId, publicKey, operationId) {
  const plan = SetupPlan.parse({ version: 1, network: "hedera-testnet", operationId, payerAccountId, publicKey,
    createMaxFeeTinybars: "200000000", messageMaxFeeTinybars: "100000000", autoRenewPeriodSeconds: 7776000 });
  PublicKey.fromStringECDSA(plan.publicKey);
  return plan;
}

/** @param {z.infer<typeof SetupPlan>} plan */
export function planDigest(plan) {
  const json = canonicalize(SetupPlan.parse(plan));
  if (!json) throw new Error("Invalid setup plan");
  return createHash("sha256").update(json).digest("hex");
}

/** This is a real setup event, never a prediction or trade authorization.
 * @param {z.infer<typeof SetupPlan>} plan */
export function setupMessage(plan) {
  const parsed = SetupPlan.parse(plan);
  return JSON.stringify({ schemaVersion: 1, eventType: "AURA_HCS_SETUP", eventId: parsed.operationId, planHash: planDigest(parsed) });
}

export function setupClient() {
  // No operator: signing must be explicit after the durable submission reservation.
  return Client.forTestnet().setMaxAttempts(1).setMaxNodesPerTransaction(1)
    .setDefaultMaxTransactionFee(Hbar.fromTinybars("200000000"))
    .setDefaultMaxQueryPayment(Hbar.fromTinybars(0)).setRequestTimeout(15_000);
}

/** Build actual frozen, unsigned SDK transactions. No private keys, HTTP or submission.
 * @param {z.infer<typeof SetupPlan>} plan
 * @param {"create" | "message"} action
 * @param {string} transactionId
 * @param {string} [topicId]
 */
export function buildSetupTransaction(plan, action, transactionId, topicId) {
  const parsed = SetupPlan.parse(plan);
  if (!/^(0\.0\.[1-9]\d{0,18})@\d+\.\d{9}$/.test(transactionId)) throw new Error("Invalid setup transaction ID");
  const id = TransactionId.fromString(transactionId);
  if (id.accountId?.toString() !== parsed.payerAccountId) throw new Error("Setup payer mismatch");
  const key = PublicKey.fromStringECDSA(parsed.publicKey);
  let transaction;
  if (action === "create" && topicId === undefined) {
    transaction = new TopicCreateTransaction()
      .setTopicMemo(`AURA HCS ${parsed.operationId}`)
      .setAdminKey(key).setSubmitKey(key)
      .setAutoRenewAccountId(parsed.payerAccountId).setAutoRenewPeriod(parsed.autoRenewPeriodSeconds)
      .setCustomFees([]).setMaxTransactionFee(Hbar.fromTinybars(parsed.createMaxFeeTinybars));
  } else if (action === "message" && /^0\.0\.[1-9]\d{0,18}$/.test(topicId ?? "")) {
    transaction = new TopicMessageSubmitTransaction().setTopicId(/** @type {string} */ (topicId))
      .setMessage(setupMessage(parsed)).setMaxChunks(1).setChunkSize(1024)
      .setMaxTransactionFee(Hbar.fromTinybars(parsed.messageMaxFeeTinybars));
  } else {
    throw new Error("Unsupported setup action or topic");
  }
  transaction.setTransactionId(id).setTransactionValidDuration(120)
    .setMaxAttempts(1).setRegenerateTransactionId(false);
  const client = setupClient();
  try {
    return transaction.freezeWith(client);
  } finally {
    client.close();
  }
}
