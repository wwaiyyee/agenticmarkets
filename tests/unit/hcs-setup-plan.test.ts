import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { PublicKey, TopicCreateTransaction, TopicMessageSubmitTransaction, Transaction } from "@hiero-ledger/sdk";
import { buildSetupTransaction, makeSetupPlan, planDigest, setupMessage } from "../../scripts/hedera/setup-plan.mjs";

// Public secp256k1 generator; test fixtures never supply a runtime private key.
const publicKey = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const plan = makeSetupPlan("0.0.123", publicKey, "11111111-1111-4111-8111-111111111111");
const transactionId = "0.0.123@1700000000.123456789";

describe("restricted HCS setup transaction builders", () => {
  it("serializes restricted keys, explicit renewal and capped create fee with no signatures", () => {
    const tx = buildSetupTransaction(plan, "create", transactionId);
    const decoded = Transaction.fromBytes(tx.toBytes());
    expect(decoded).toBeInstanceOf(TopicCreateTransaction);
    const create = decoded as TopicCreateTransaction;
    expect(create.getAdminKey()?.toString()).toBe(PublicKey.fromStringECDSA(publicKey).toString());
    expect(create.getSubmitKey()?.toString()).toBe(create.getAdminKey()?.toString());
    expect(create.getAutoRenewAccountId()?.toString()).toBe(plan.payerAccountId);
    expect(create.getAutoRenewPeriod().seconds.toString()).toBe("7776000");
    expect(create.getCustomFees()).toEqual([]);
    expect(create.getFeeScheduleKey()).toBeNull();
    expect(create.maxTransactionFee?.toTinybars().toString()).toBe("200000000");
    expect(create.transactionId?.toString()).toBe(transactionId);
    expect(create.transactionValidDuration).toBe(120);
    expect(create.getSignatures().getFlatSignatureList().every(signatures => signatures.size === 0)).toBe(true);
    expect(tx.maxAttempts).toBe(1);
    expect(tx.regenerateTransactionId).toBe(false);
    expect(tx.nodeAccountIds).toHaveLength(1);
  });
  it("serializes one bounded setup event with a distinct fee cap", () => {
    const tx = buildSetupTransaction(plan, "message", transactionId, "0.0.456");
    if (!(tx instanceof TopicMessageSubmitTransaction)) throw new Error("Wrong transaction type");
    // Native SDK decoding uses instanceof Uint8Array: exercise it in the actual
    // Node CLI environment, outside jsdom's separate typed-array realm.
    const decoded = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", `
      import { Transaction, TopicMessageSubmitTransaction } from '@hiero-ledger/sdk';
      const tx = Transaction.fromBytes(Buffer.from(process.argv[1], 'base64'));
      if (!(tx instanceof TopicMessageSubmitTransaction)) throw new Error('Wrong transaction type');
      console.log(JSON.stringify({topicId:tx.topicId.toString(),message:Buffer.from(tx.message).toString(),fee:tx.maxTransactionFee.toTinybars().toString(),unsigned:tx.getSignatures().getFlatSignatureList().every(s=>s.size===0)}));
    `, Buffer.from(tx.toBytes()).toString("base64")], { encoding: "utf8" }));
    expect(decoded.topicId).toBe("0.0.456");
    expect(decoded.message).toBe(setupMessage(plan));
    expect(decoded.unsigned).toBe(true);
    expect(Buffer.byteLength(setupMessage(plan))).toBeLessThanOrEqual(1024);
    expect(decoded.fee).toBe("100000000");
    expect(tx.maxChunks).toBe(1);
    expect(tx.regenerateTransactionId).toBe(false);
  });
  it("binds public event and plan digest to the stable operation and signer", () => {
    expect(JSON.parse(setupMessage(plan))).toMatchObject({ eventType: "AURA_HCS_SETUP", eventId: plan.operationId, planHash: planDigest(plan) });
    expect(planDigest({ ...plan })).toBe(planDigest(plan));
    expect(planDigest({ ...plan, payerAccountId: "0.0.124" })).not.toBe(planDigest(plan));
  });
  it.each([
    { network: "mainnet" }, { createMaxFeeTinybars: "200000001" }, { messageMaxFeeTinybars: "100000001" },
    { autoRenewPeriodSeconds: 1 }, { publicKey: "bad" }, { arbitraryTarget: "0.0.456" },
  ])("rejects modified plan constraints %j", patch => {
    expect(() => buildSetupTransaction({ ...plan, ...patch } as typeof plan, "create", transactionId)).toThrow();
  });
  it.each(["0.0.999@1700000000.123456789", `${transactionId}?scheduled`, `${transactionId}/1`])("rejects a wrong payer or special transaction ID %s", id => {
    expect(() => buildSetupTransaction(plan, "create", id)).toThrow();
  });
  it("rejects invalid action/topic combinations", () => {
    expect(() => buildSetupTransaction(plan, "create", transactionId, "0.0.456")).toThrow();
    expect(() => buildSetupTransaction(plan, "message", transactionId)).toThrow();
    expect(() => buildSetupTransaction(plan, "message", transactionId, "../../path")).toThrow();
  });
});
