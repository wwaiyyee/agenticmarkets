import { beforeEach, expect, it, vi } from "vitest";
import type { Collection, Document } from "mongodb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/mongodb", () => ({ COLLECTIONS: {}, getCollection: vi.fn() }));
import { FeePaymentError, loadFeeSettings, longZeroAddress, swapFeeTinybars, verifyFeePayment, type VerifyFeeInput } from "@/lib/service-fees";

const payer = "0x1111111111111111111111111111111111111111", hash = `0x${"ab".repeat(32)}`, now = Date.parse("2026-12-06T15:00:00Z");
const settings = loadFeeSettings({ ENABLE_SERVICE_FEES: true, AURA_FEE_RECIPIENT_ACCOUNT_ID: undefined, HEDERA_AGENT_ACCOUNT_ID: "0.0.11755482", AURA_ANALYSIS_FEE_TINYBARS: 100_000_000, AURA_SWAP_FEE_BPS: 30 })!;
let tx: Record<string, unknown>, receipt: Record<string, unknown> | Error, blockTime: number, stored: Map<string, Document>;

function deps() {
  const payments = {
    insertOne: vi.fn(async (doc: Document) => { if (stored.has(doc._id)) throw Object.assign(new Error("dup"), { code: 11000 }); stored.set(doc._id, doc); }),
    findOne: vi.fn(async (filter: Document) => stored.get(filter._id) ?? null),
  } as unknown as Collection<Document>;
  return {
    client: {
      getTransactionReceipt: vi.fn(async () => { if (receipt instanceof Error) throw receipt; return receipt; }),
      getTransaction: vi.fn(async () => tx),
      getBlock: vi.fn(async () => ({ timestamp: BigInt(blockTime) })),
    } as never,
    payments: async () => payments, now: () => now, sleep: async () => undefined, attempts: 2,
  };
}
const input = (over: Partial<VerifyFeeInput> = {}): VerifyFeeInput => ({ txHash: hash, payer, purpose: "ANALYSIS", investigationId: "a".repeat(64), minTinybars: 100_000_000n, settings, ...over });
const code = async (promise: Promise<unknown>) => { try { await promise; return "OK"; } catch (error) { return error instanceof FeePaymentError ? error.code : String(error); } };

beforeEach(() => {
  tx = { from: payer, to: settings.recipientEvm, value: 1_000_000_000_000_000_000n, chainId: 296 };
  receipt = { status: "success", blockNumber: 10n };
  blockTime = now / 1000 - 60; stored = new Map();
});

it("derives the treasury's long-zero address and the swap fee in exact tinybars", () => {
  expect(longZeroAddress("0.0.11755482")).toBe("0x0000000000000000000000000000000000b35fda");
  expect(settings).toMatchObject({ recipientAccountId: "0.0.11755482", analysisFeeTinybars: 100_000_000n, swapFeeBps: 30 });
  expect(swapFeeTinybars("100000000", 30)).toBe(300_000n);
  expect(swapFeeTinybars("1", 30)).toBe(1n);
  expect(loadFeeSettings({ ENABLE_SERVICE_FEES: false, AURA_FEE_RECIPIENT_ACCOUNT_ID: undefined, HEDERA_AGENT_ACCOUNT_ID: "0.0.1", AURA_ANALYSIS_FEE_TINYBARS: 1, AURA_SWAP_FEE_BPS: 1 })).toBeNull();
});

it("accepts a successful, recent payment from the signed-in wallet to the treasury, once per purpose", async () => {
  const d = deps();
  expect(await verifyFeePayment(input(), d)).toBe(100_000_000n);
  expect(stored.get(`hedera-testnet:${hash}`)).toMatchObject({ purpose: "ANALYSIS", payer, tinybars: "100000000" });
  // The same request retrying with the same payment is fine; any other use is a replay.
  expect(await code(verifyFeePayment(input(), d))).toBe("OK");
  expect(await code(verifyFeePayment(input({ investigationId: "b".repeat(64) }), d))).toBe("REUSED");
  expect(await code(verifyFeePayment(input({ purpose: "SWAP_FEE", minTinybars: 1n }), d))).toBe("REUSED");
});

it("rejects missing, unfound, failed, foreign, misdirected, underpaid, stale and wrong-chain payments", async () => {
  expect(await code(verifyFeePayment(input({ txHash: undefined }), deps()))).toBe("MISSING");
  expect(await code(verifyFeePayment(input({ txHash: "0x1234" }), deps()))).toBe("MISSING");
  receipt = new Error('Transaction receipt with hash "0x" could not be found.');
  expect(await code(verifyFeePayment(input(), deps()))).toBe("NOT_FOUND");
  receipt = new Error("fetch failed");
  expect(await code(verifyFeePayment(input(), deps()))).toBe("UNAVAILABLE");
  receipt = { status: "reverted", blockNumber: 10n };
  expect(await code(verifyFeePayment(input(), deps()))).toBe("FAILED");
  receipt = { status: "success", blockNumber: 10n };
  expect(await code(verifyFeePayment(input({ payer: `0x${"2".repeat(40)}` }), deps()))).toBe("WRONG_SENDER");
  tx.to = `0x${"3".repeat(40)}`;
  expect(await code(verifyFeePayment(input(), deps()))).toBe("WRONG_RECIPIENT");
  tx.to = settings.recipientEvm; tx.value = 999_999_990_000_000_000n;
  expect(await code(verifyFeePayment(input(), deps()))).toBe("UNDERPAID");
  tx.value = 1_000_000_000_000_000_000n; blockTime = now / 1000 - 31 * 60;
  expect(await code(verifyFeePayment(input(), deps()))).toBe("STALE");
  blockTime = now / 1000; tx.chainId = 1;
  expect(await code(verifyFeePayment(input(), deps()))).toBe("WRONG_NETWORK");
  expect(stored.size).toBe(0);
});
