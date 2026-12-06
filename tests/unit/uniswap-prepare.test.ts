import { describe, expect, it, vi } from "vitest";
import { UnsignedTransactionSchema } from "@/shared/schemas";
import type { ApprovedTradeIntent, SwapQuote } from "@/shared/types";
import type { UserGuardContext } from "@/modules/web3/uniswap/guard";
import { prepareUniswapSwap } from "@/modules/web3/uniswap/prepare";
import { uniswapRouteDigest, type UniswapProviderQuote } from "@/modules/web3/uniswap/quote";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";
import { CAPTURED_SEPOLIA_SWAP as C, CAPTURED_SEPOLIA_V3_SWAP } from "../fixtures/uniswap-sepolia";

const ETH = "0x0000000000000000000000000000000000000000";
const USDC = C.tokenOut;
const USER = C.from;
const NOW = Number(C.deadline - 600n) * 1000;

const providerQuote: UniswapProviderQuote = {
  chainId: 11155111, swapper: USER, tradeType: "EXACT_INPUT", slippage: 1, quoteId: "provider-q-1",
  input: { amount: C.value, token: ETH }, output: { amount: "46767107", token: USDC, recipient: USER, minimumAmount: C.minOut.toString() },
};
const core = { actor: USER, tokenIn: ETH, tokenOut: USDC, amountIn: C.value, expectedOut: "46767107", minOut: C.minOut.toString() };
const quote: SwapQuote = {
  ...core, quoteId: "q-1", provenance: "LIVE", network: "ethereum-sepolia", provider: "uniswap-trading-api", routeSummary: "ETH -> USDC",
  priceImpactBps: 30, feeAmount: null, feeUnit: null, createdAt: new Date(NOW - 5_000).toISOString(), expiresAt: new Date(NOW + 25_000).toISOString(),
  routeDigest: uniswapRouteDigest(core, providerQuote),
};
const intent: ApprovedTradeIntent = {
  ...fixtureLiveApprovedIntent, intentId: "intent-1", network: "ethereum-sepolia", chainId: 11155111, executionMode: "USER_SIGNED",
  actor: USER, recipient: USER, allowlistedRouter: C.to, tokenIn: ETH, tokenOut: USDC, amountIn: C.value, minOut: C.minOut.toString(),
  slippageBps: 100, quoteId: "q-1", quoteDigest: quote.routeDigest, decisionHash: "d".repeat(64), auditProofRef: "decision-finalized:inv-1",
  expiresAt: new Date(Number(C.deadline) * 1000).toISOString(),
};
const ctx: UserGuardContext = {
  now: NOW, executionEnabled: true, sessionAddress: USER, quote, providerQuote,
  decisionAudit: { eventId: "decision-finalized:inv-1", eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: "d".repeat(64) },
};

function api(swap: Record<string, unknown> = {}, status = 200) {
  return vi.fn<typeof fetch>(async () => ({
    ok: status === 200, status,
    json: async () => ({ requestId: "req-1", swap: { to: C.to, from: C.from, data: C.data, value: "0x038d7ea4c68000", chainId: C.chainId, gasLimit: "411976", ...swap } }),
  }) as Response);
}

describe("Uniswap user swap preparation", () => {
  it("returns one decoded, schema-valid unsigned swap for the user to sign", async () => {
    const fetchFn = api();
    const txs = await prepareUniswapSwap(intent, ctx, { apiKey: "test-key", fetchFn });
    expect(txs).toHaveLength(1);
    expect(UnsignedTransactionSchema.parse(txs[0])).toEqual({
      intentId: "intent-1", network: "ethereum-sepolia", chainId: 11155111, actionType: "SWAP", target: C.to,
      calldata: C.data, value: C.value, from: USER, deadline: C.deadline.toString(),
    });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://trade-api.gateway.uniswap.org/v1/swap");
    expect(JSON.parse(String(init?.body))).toEqual({ quote: providerQuote, deadline: Number(C.deadline), simulateTransaction: true, refreshGasPrice: true });
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
  });

  it("blocks before calling the provider when the guard fails", async () => {
    const fetchFn = api();
    await expect(prepareUniswapSwap(intent, { ...ctx, executionEnabled: false }, { apiKey: "test-key", fetchFn }))
      .rejects.toMatchObject({ code: "BLOCKED", violations: ["Testnet execution is disabled."] });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("is unavailable without a key or on provider errors", async () => {
    await expect(prepareUniswapSwap(intent, ctx, { apiKey: "", fetchFn: api() })).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(prepareUniswapSwap(intent, ctx, { apiKey: "k", fetchFn: api({}, 400) })).rejects.toMatchObject({ code: "UNAVAILABLE" });
    const down = vi.fn<typeof fetch>(async () => { throw new TypeError("down"); });
    await expect(prepareUniswapSwap(intent, ctx, { apiKey: "k", fetchFn: down })).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it.each([
    ["other router", { to: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" }],
    ["other sender", { from: "0x4444444444444444444444444444444444444444" }],
    ["extra value", { value: "0x038d7ea4c68001" }],
    ["other chain", { chainId: 1 }],
    ["trailing data", { data: C.data + "00" }],
    ["malformed value", { value: "-1" }],
  ])("refuses a provider transaction with %s", async (_label, swap) => {
    await expect(prepareUniswapSwap(intent, ctx, { apiKey: "k", fetchFn: api(swap) })).rejects.toMatchObject({ code: "UNSAFE_TRANSACTION" });
  });

  it("shortens a provider deadline that outlives the intent instead of extending approval", async () => {
    const shorter = { ...intent, expiresAt: new Date((Number(C.deadline) - 60) * 1000).toISOString() };
    const [tx] = await prepareUniswapSwap(shorter, ctx, { apiKey: "k", fetchFn: api() });
    expect(tx.deadline).toBe((C.deadline - 60n).toString());
    expect(tx.calldata).not.toBe(C.data);
  });

  it("prepares the real v3-route provider transaction", async () => {
    const V = CAPTURED_SEPOLIA_V3_SWAP;
    const v3Intent = { ...intent, minOut: V.minOut.toString(), expiresAt: new Date(Number(V.deadline - 1200n) * 1000).toISOString() };
    const v3Quote = { ...quote, minOut: V.minOut.toString(), routeDigest: uniswapRouteDigest({ ...core, minOut: V.minOut.toString() }, providerQuote) };
    const [tx] = await prepareUniswapSwap({ ...v3Intent, quoteDigest: v3Quote.routeDigest }, { ...ctx, quote: v3Quote },
      { apiKey: "k", fetchFn: api({ data: V.data }) });
    expect(tx).toMatchObject({ target: V.to, value: V.value, deadline: (V.deadline - 1200n).toString() });
  });
});
