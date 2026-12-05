import { describe, expect, it, vi } from "vitest";
import { HCS_TESTNET_MIRROR, readHcsMessageProof } from "@/modules/web3/hedera/mirror";

const expected = { transactionId: "0.0.123@1700000000.123456789", topicId: "0.0.456", message: '{"eventId":"fixture-event"}', sequenceNumber: "7" };
const transaction = {
  transaction_id: "0.0.123-1700000000-123456789", name: "CONSENSUSSUBMITMESSAGE", result: "SUCCESS",
  entity_id: "0.0.456", consensus_timestamp: "1700000001.987654321", nonce: 0, scheduled: false, charged_tx_fee: 1234,
};
const message = {
  topic_id: expected.topicId, payer_account_id: "0.0.123", consensus_timestamp: transaction.consensus_timestamp,
  sequence_number: 7, message: Buffer.from(expected.message).toString("base64"), chunk_info: null,
};
const response = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;
function provider(tx: unknown = { transactions: [transaction] }, msg: unknown = message) {
  return vi.fn<typeof fetch>().mockResolvedValueOnce(response(tx)).mockResolvedValueOnce(response(msg));
}

describe("HCS mirror proof", () => {
  it("binds exact bytes to a successful transaction and retains nanoseconds", async () => {
    const fetchFn = provider();
    const proof = await readHcsMessageProof(expected, fetchFn);
    expect(proof).toMatchObject({ status: "VERIFIED", sequenceNumber: "7", consensusTimestamp: "1700000001.987654321", chargedFeeTinybars: "1234" });
    expect(proof.messageHash).toHaveLength(64);
    expect(fetchFn.mock.calls[0][0]).toBe(`${HCS_TESTNET_MIRROR}/api/v1/transactions/0.0.123-1700000000-123456789?nonce=0&scheduled=false`);
    expect(fetchFn.mock.calls[1][0]).toBe(`${HCS_TESTNET_MIRROR}/api/v1/topics/messages/1700000001.987654321`);
    expect(fetchFn.mock.calls.every(([, options]) => options?.redirect === "error" && options?.signal)).toBe(true);
  });
  it.each([
    { topic_id: "0.0.999" }, { payer_account_id: "0.0.999" }, { sequence_number: 8 },
    { sequence_number: Number.MAX_SAFE_INTEGER + 1 }, { consensus_timestamp: "1700000001.987654320" },
    { message: Buffer.from('{ "eventId":"fixture-event"}').toString("base64") },
    { message: `${message.message}\n` }, { message: "invalid base64!" },
    { chunk_info: { number: 1, total: 2 } }, { consensus_timestamp: "1700000001.987" },
  ])("rejects altered message evidence %j", async patch => {
    await expect(readHcsMessageProof(expected, provider(undefined, { ...message, ...patch }))).rejects.toMatchObject({ code: "INVALID_PROOF" });
  });
  it.each([
    { transaction_id: "0.0.999-1700000000-123456789" }, { entity_id: "0.0.999" }, { entity_id: null },
    { nonce: 1 }, { scheduled: true }, { name: "CRYPTOTRANSFER" }, { charged_tx_fee: -1 },
  ])("rejects unrelated transaction evidence %j", async patch => {
    await expect(readHcsMessageProof(expected, provider({ transactions: [{ ...transaction, ...patch }] }))).rejects.toMatchObject({ code: "INVALID_PROOF" });
  });
  it("does not count a failed transaction as proof", async () => {
    await expect(readHcsMessageProof(expected, provider({ transactions: [{ ...transaction, result: "INVALID_SIGNATURE" }] }))).rejects.toMatchObject({ code: "TRANSACTION_NOT_SUCCESSFUL" });
  });
  it("accepts one success beside a duplicate but rejects two successes", async () => {
    await expect(readHcsMessageProof(expected, provider({ transactions: [transaction, { ...transaction, result: "DUPLICATE_TRANSACTION" }] }))).resolves.toMatchObject({ status: "VERIFIED" });
    await expect(readHcsMessageProof(expected, provider({ transactions: [transaction, transaction] }))).rejects.toMatchObject({ code: "INVALID_PROOF" });
  });
  it("validates the initial transaction when chunk metadata is present", async () => {
    const chunk = { number: 1, total: 1, initial_transaction_id: { account_id: "0.0.123", transaction_valid_start: "1700000000.123456789", nonce: 0, scheduled: false } };
    await expect(readHcsMessageProof(expected, provider(undefined, { ...message, chunk_info: chunk }))).resolves.toMatchObject({ status: "VERIFIED" });
    await expect(readHcsMessageProof(expected, provider(undefined, { ...message, chunk_info: { ...chunk, initial_transaction_id: { ...chunk.initial_transaction_id, account_id: "0.0.999" } } }))).rejects.toMatchObject({ code: "INVALID_PROOF" });
  });
  it.each([404, 500])("leaves missing/unavailable evidence unverified (%s)", async status => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue({ ok: false, status } as Response);
    await expect(readHcsMessageProof(expected, fetchFn)).rejects.toMatchObject({ code: status === 404 ? "NOT_INDEXED" : "UNAVAILABLE" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it("sanitizes provider errors and never retries", async () => {
    const fetchFn = vi.fn<typeof fetch>().mockRejectedValue(new Error("secret provider details"));
    await expect(readHcsMessageProof(expected, fetchFn)).rejects.toThrow("HCS proof unavailable");
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
  it.each([
    { transactionId: "0.0.123@1700000000.123456789?scheduled" }, { topicId: "../../path" },
    { message: "" }, { message: "é".repeat(513) }, { sequenceNumber: "01" },
  ])("rejects invalid expectations before HTTP %j", async patch => {
    const fetchFn = provider();
    await expect(readHcsMessageProof({ ...expected, ...patch }, fetchFn)).rejects.toMatchObject({ code: "INVALID_PROOF" });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
