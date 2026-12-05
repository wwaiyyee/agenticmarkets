import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { buildTopicMessageTransaction, createSdkSubmitter, HCS_MESSAGE_MAX_FEE_TINYBARS } from "@/modules/web3/hedera/submitter";

const params = { payerAccountId: "0.0.123", topicId: "0.0.456", message: '{"eventId":"x"}', transactionId: "0.0.123@1700000000.123456789" };

describe("HCS SDK submitter", () => {
  it("builds one unsigned, capped, single-chunk message with a fixed transaction ID", () => {
    const tx = buildTopicMessageTransaction(params);
    // Decode the serialized bytes with the SDK in plain Node: jsdom's separate
    // typed-array realm breaks the SDK's instanceof checks.
    const decoded = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `
      import { Transaction, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
      const tx = Transaction.fromBytes(Buffer.from(process.argv[1], 'base64'));
      if (!(tx instanceof TopicMessageSubmitTransaction)) throw new Error('Wrong transaction type');
      console.log(JSON.stringify({ topicId: tx.topicId.toString(), message: Buffer.from(tx.message).toString(),
        id: tx.transactionId.toString(), fee: tx.maxTransactionFee.toTinybars().toString(), valid: tx.transactionValidDuration,
        unsigned: tx.getSignatures().getFlatSignatureList().every(s => s.size === 0) }));
    `, Buffer.from(tx.toBytes()).toString("base64")], { encoding: "utf8" }));
    expect(decoded).toEqual({ topicId: params.topicId, message: params.message, id: params.transactionId,
      fee: HCS_MESSAGE_MAX_FEE_TINYBARS, valid: 120, unsigned: true });
    expect(tx.maxChunks).toBe(1);
    expect(tx.maxAttempts).toBe(1);
    expect(tx.regenerateTransactionId).toBe(false);
    expect(tx.nodeAccountIds).toHaveLength(1);
  });

  it.each([
    { payerAccountId: "0.0.999" },
    { topicId: "0.0.0" },
    { topicId: "1.2.3" },
    { transactionId: "0.0.123@1700000000.1" },
    { message: "" },
    { message: "x".repeat(1025) },
  ])("rejects invalid parameters %j", patch => {
    expect(() => buildTopicMessageTransaction({ ...params, ...patch })).toThrow();
  });

  it("generates payer-bound transaction IDs and rejects malformed keys without echoing them", () => {
    // secp256k1 private key 1: a public test value, not a funded account key.
    const submitter = createSdkSubmitter({ payerAccountId: "0.0.123", privateKey: `0x${"0".repeat(63)}1` });
    expect(submitter.newTransactionId()).toMatch(/^0\.0\.123@\d+\.\d{9}$/);
    const secret = "not-a-key-value";
    expect(() => createSdkSubmitter({ payerAccountId: "0.0.123", privateKey: secret })).toThrow(/^HCS payer key must be/);
    try { createSdkSubmitter({ payerAccountId: "0.0.123", privateKey: secret }); } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
    expect(() => createSdkSubmitter({ payerAccountId: "bad", privateKey: `${"0".repeat(63)}1` })).toThrow();
  });
});
