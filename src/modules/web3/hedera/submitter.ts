import "server-only";
import { Client, Hbar, PrivateKey, TopicMessageSubmitTransaction, TransactionId } from "@hiero-ledger/sdk";
import { HCS_EVENT_MAX_BYTES } from "./events";
import { HCS_TX_VALID_SECONDS, type HcsSubmitter } from "./publisher";

/** 0.05 HBAR. The live setup message cost 476282 tinybars, so this is a ~10x margin, not a target. */
export const HCS_MESSAGE_MAX_FEE_TINYBARS = "5000000";

const ENTITY_ID = /^0\.0\.[1-9]\d{0,18}$/;
const TRANSACTION_ID = /^(0\.0\.[1-9]\d{0,18})@\d+\.\d{9}$/;

function testnetClient() {
  // No operator: every transaction is signed explicitly after its outbox reservation.
  // One node and one attempt, so the SDK never re-sends on its own.
  return Client.forTestnet()
    .setMaxAttempts(1)
    .setMaxNodesPerTransaction(1)
    .setDefaultMaxTransactionFee(Hbar.fromTinybars(HCS_MESSAGE_MAX_FEE_TINYBARS))
    .setDefaultMaxQueryPayment(Hbar.fromTinybars(0))
    .setRequestTimeout(15_000);
}

/** Build the exact frozen, unsigned single-chunk message transaction. */
export function buildTopicMessageTransaction(params: { payerAccountId: string; topicId: string; message: string; transactionId: string }) {
  const { payerAccountId, topicId, message, transactionId } = params;
  const match = TRANSACTION_ID.exec(transactionId);
  if (!ENTITY_ID.test(payerAccountId) || !ENTITY_ID.test(topicId) || !match || match[1] !== payerAccountId) {
    throw new Error("Invalid HCS message transaction parameters");
  }
  const size = Buffer.byteLength(message, "utf8");
  if (size === 0 || size > HCS_EVENT_MAX_BYTES) throw new Error("HCS message must fit in one chunk");

  const transaction = new TopicMessageSubmitTransaction()
    .setTopicId(topicId)
    .setMessage(message)
    .setMaxChunks(1)
    .setChunkSize(HCS_EVENT_MAX_BYTES)
    .setMaxTransactionFee(Hbar.fromTinybars(HCS_MESSAGE_MAX_FEE_TINYBARS))
    .setTransactionId(TransactionId.fromString(transactionId))
    .setTransactionValidDuration(HCS_TX_VALID_SECONDS);
  transaction.setMaxAttempts(1).setRegenerateTransactionId(false);
  const client = testnetClient();
  try {
    return transaction.freezeWith(client);
  } finally {
    client.close();
  }
}

/** Testnet-only submitter for the audit payer. The key never leaves this closure and is never logged. */
export function createSdkSubmitter(params: { payerAccountId: string; privateKey: string }): HcsSubmitter {
  if (!ENTITY_ID.test(params.payerAccountId)) throw new Error("Invalid HCS payer account");
  let key: PrivateKey;
  try {
    key = PrivateKey.fromStringECDSA(params.privateKey.trim().replace(/^0x/, ""));
  } catch {
    throw new Error("HCS payer key must be a raw ECDSA secp256k1 key");
  }
  return {
    newTransactionId: () => TransactionId.generate(params.payerAccountId).toString(),
    async submit({ topicId, message, transactionId }) {
      const transaction = buildTopicMessageTransaction({ payerAccountId: params.payerAccountId, topicId, message, transactionId });
      await transaction.sign(key);
      const client = testnetClient();
      try {
        await transaction.execute(client);
      } finally {
        client.close();
      }
    },
  };
}
