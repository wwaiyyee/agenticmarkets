import { describe, expect, it, vi } from "vitest";
import { MongoServerError, type Collection } from "mongodb";
import type { SwapQuote } from "@/shared/types";
import { createMongoQuoteStore, type StoredQuoteRecord } from "@/modules/web3/quote-store";
import { uniswapRouteDigest, type UniswapProviderQuote } from "@/modules/web3/uniswap/quote";

const USER = "0x3333333333333333333333333333333333333333";
const ETH = "0x0000000000000000000000000000000000000000";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
const providerQuote: UniswapProviderQuote = {
  chainId: 11155111, swapper: USER, tradeType: "EXACT_INPUT", slippage: 1, quoteId: "provider-q-1",
  input: { amount: "1000000000000000", token: ETH }, output: { amount: "46767107", token: USDC, recipient: USER, minimumAmount: "46299435" },
};
const core = { actor: USER, tokenIn: ETH, tokenOut: USDC, amountIn: "1000000000000000", expectedOut: "46767107", minOut: "46299435" };
const uniswap: SwapQuote = {
  ...core, quoteId: "q-uni", provenance: "LIVE", network: "ethereum-sepolia", provider: "uniswap-trading-api", routeSummary: "ETH -> USDC",
  priceImpactBps: 30, feeAmount: null, feeUnit: null, createdAt: "2026-12-06T03:00:00.000Z", expiresAt: "2026-12-06T03:00:30.000Z",
  routeDigest: uniswapRouteDigest(core, providerQuote),
};
const saucer: SwapQuote = {
  quoteId: "q-sauce", provenance: "LIVE", network: "hedera-testnet", provider: "saucerswap-v1", routeSummary: "HBAR -> SAUCE", actor: "0.0.7777",
  tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000", expectedOut: "55689035", minOut: "55132144", priceImpactBps: 0,
  feeAmount: "300000", feeUnit: "tinybar", createdAt: "2026-12-06T03:00:00.000Z", expiresAt: "2026-12-06T03:00:30.000Z", routeDigest: "f".repeat(64),
};
const clock = () => new Date("2026-12-06T03:00:01.000Z");

function memory() {
  const rows: StoredQuoteRecord[] = [];
  const col = {
    insertOne: vi.fn<(doc: StoredQuoteRecord & { _id?: string }, options?: unknown) => Promise<{ acknowledged: boolean }>>(async doc => {
      if (rows.some(r => r.quoteId === doc.quoteId)) throw new MongoServerError({ message: "E11000 duplicate key", code: 11000 });
      doc._id = "generated";
      rows.push(structuredClone(doc));
      return { acknowledged: true };
    }),
    findOne: vi.fn(async (filter: { quoteId: string }) => rows.find(r => r.quoteId === filter.quoteId) ?? null),
  };
  return { rows, col, store: createMongoQuoteStore(col as unknown as Collection<StoredQuoteRecord>, clock) };
}

describe("MongoDB quote store", () => {
  it("round-trips a Uniswap quote with its provider quote", async () => {
    const { store, rows, col } = memory();
    await store.save(uniswap, providerQuote);
    expect(rows[0]).toMatchObject({ quoteId: "q-uni", network: "ethereum-sepolia", provider: "uniswap-trading-api", expiresAt: new Date(uniswap.expiresAt) });
    expect(col.insertOne.mock.calls[0][1]).toEqual({ writeConcern: { w: "majority", j: true } });
    await expect(store.load("q-uni")).resolves.toEqual({ quote: uniswap, providerQuote });
  });

  it("round-trips a SaucerSwap quote without a provider quote", async () => {
    const { store } = memory();
    await store.save(saucer);
    await expect(store.load("q-sauce")).resolves.toEqual({ quote: saucer, providerQuote: null });
  });

  it("returns null for an unknown quote", async () => {
    await expect(memory().store.load("missing")).resolves.toBeNull();
  });

  it("never overwrites an existing quote", async () => {
    const { store } = memory();
    await store.save(saucer);
    await expect(store.save({ ...saucer, minOut: "1" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(store.load("q-sauce")).resolves.toMatchObject({ quote: { minOut: "55132144" } });
  });

  it.each([
    ["non-LIVE quote", { ...saucer, provenance: "TEST_FIXTURE" as const }, undefined],
    ["Uniswap quote without provider quote", uniswap, undefined],
    ["Uniswap quote with a different provider quote", uniswap, { ...providerQuote, quoteId: "other" }],
    ["provider quote on a SaucerSwap quote", saucer, providerQuote],
  ] as [string, SwapQuote, UniswapProviderQuote | undefined][])("refuses to save a %s", async (_label, quote, raw) => {
    const { store, col } = memory();
    await expect(store.save(quote, raw)).rejects.toThrow();
    expect(col.insertOne).not.toHaveBeenCalled();
  });

  it("refuses to load a record that was altered after saving", async () => {
    const { store, rows } = memory();
    await store.save(uniswap, providerQuote);
    rows[0].providerQuote = { ...providerQuote, output: { ...providerQuote.output, minimumAmount: "1" } };
    await expect(store.load("q-uni")).rejects.toMatchObject({ code: "INVALID" });
    rows[0] = { ...rows[0], providerQuote, quote: { ...uniswap, quoteId: "q-other" } };
    await expect(store.load("q-uni")).rejects.toMatchObject({ code: "INVALID" });
  });

  it("rethrows unexpected database failures", async () => {
    const { store, col } = memory();
    col.insertOne.mockRejectedValueOnce(new Error("down"));
    await expect(store.save(saucer)).rejects.toThrow("down");
  });
});
