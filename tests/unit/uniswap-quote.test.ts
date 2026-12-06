import { describe, expect, it, vi } from "vitest";
import { SwapQuoteSchema } from "@/shared/schemas";
import type { TradeRequest } from "@/shared/types";
import { quoteUniswap, uniswapRouteDigest } from "@/modules/web3/uniswap/quote";
import { fixtureHederaTradeRequest, fixtureSepoliaTradeRequest } from "../fixtures/contracts";

const ETH = "0x0000000000000000000000000000000000000000";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
const USER = "0x3333333333333333333333333333333333333333";
const NOW = Date.parse("2026-12-06T03:00:00.000Z");
const request: TradeRequest = { ...fixtureSepoliaTradeRequest, tokenIn: ETH, tokenOut: USDC, amountIn: "1000000000000000", slippageBps: 100 };

// Shape follows the Trading API OpenAPI ClassicQuote; values are deterministic test inputs.
function providerQuote(patch: Record<string, unknown> = {}) {
  return {
    chainId: 11155111, swapper: USER, tradeType: "EXACT_INPUT", slippage: 1, quoteId: "provider-q-1",
    input: { amount: "1000000000000000", token: ETH, maximumAmount: "1000000000000000" },
    output: { amount: "46767107", token: USDC, recipient: USER, minimumAmount: "46299435" },
    gasFee: "449234291264", priceImpact: 0.3, routeString: "[v4] 100.00% = [0.3%] [60]", blockNumber: "12279752",
    ...patch,
  };
}

function api(options: { status?: number; routing?: string; permitData?: unknown; quote?: unknown; reject?: boolean } = {}) {
  return vi.fn<typeof fetch>(async () => {
    if (options.reject) throw new TypeError("network down");
    const status = options.status ?? 200;
    return { ok: status === 200, status, json: async () => ({
      requestId: "req-1", routing: options.routing ?? "CLASSIC", permitData: "permitData" in options ? options.permitData : null,
      quote: options.quote ?? providerQuote(),
    }) } as Response;
  });
}

const run = (fetchFn: typeof fetch, input: TradeRequest = request) => quoteUniswap(input, { apiKey: "test-key", fetchFn, now: () => NOW });

describe("Uniswap Sepolia quote", () => {
  it("returns a LIVE, schema-valid quote bound to the provider quote", async () => {
    const fetchFn = api();
    const { quote, providerQuote: raw } = await run(fetchFn);
    expect(SwapQuoteSchema.parse(quote)).toEqual(quote);
    expect(quote).toMatchObject({
      provenance: "LIVE", network: "ethereum-sepolia", provider: "uniswap-trading-api", actor: USER, tokenIn: ETH, tokenOut: USDC,
      amountIn: "1000000000000000", expectedOut: "46767107", minOut: "46299435", priceImpactBps: 30, feeAmount: "449234291264",
      createdAt: "2026-12-06T03:00:00.000Z", expiresAt: "2026-12-06T03:00:30.000Z",
    });
    expect(quote.routeDigest).toBe(uniswapRouteDigest(quote, raw));
    expect(uniswapRouteDigest(quote, { ...raw, quoteId: "other" })).not.toBe(quote.routeDigest);
  });

  it("sends the reviewed request with the key only in the header", async () => {
    const fetchFn = api();
    await run(fetchFn);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe("https://trade-api.gateway.uniswap.org/v1/quote");
    expect(init).toMatchObject({ method: "POST", redirect: "error", cache: "no-store" });
    expect((init?.headers as Record<string, string>)["x-api-key"]).toBe("test-key");
    expect((init?.headers as Record<string, string>)["x-universal-router-version"]).toBe("2.1.2");
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      type: "EXACT_INPUT", amount: "1000000000000000", tokenInChainId: 11155111, tokenOutChainId: 11155111, tokenIn: ETH, tokenOut: USDC,
      swapper: USER, slippageTolerance: 1, routingPreference: "BEST_PRICE", protocols: ["V2", "V3", "V4"],
    });
    expect(String(init?.body)).not.toContain("test-key");
  });

  it("accepts a lowercase allowlisted token and returns the checksummed address", async () => {
    const { quote } = await run(api(), { ...request, tokenOut: USDC.toLowerCase() });
    expect(quote.tokenOut).toBe(USDC);
  });

  it.each([
    ["Hedera request", fixtureHederaTradeRequest],
    ["ERC-20 input", { ...request, tokenIn: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14" }],
    ["non-allowlisted output", { ...request, tokenOut: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984" }],
  ])("rejects %s before any network call", async (_label, input) => {
    const fetchFn = api();
    await expect(run(fetchFn, input as TradeRequest)).rejects.toMatchObject({ code: "UNSUPPORTED" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("is unavailable without an API key", async () => {
    const fetchFn = api();
    await expect(quoteUniswap(request, { apiKey: "", fetchFn })).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    ["404", { status: 404 }, "NO_LIQUIDITY"],
    ["401", { status: 401 }, "UNAVAILABLE"],
    ["500", { status: 500 }, "UNAVAILABLE"],
    ["network error", { reject: true }, "UNAVAILABLE"],
    ["malformed body", { quote: "zz" }, "INCONSISTENT"],
    ["UniswapX routing", { routing: "DUTCH_V2" }, "INCONSISTENT"],
    ["permit required", { permitData: { domain: {} } }, "INCONSISTENT"],
    ["other swapper", { quote: providerQuote({ swapper: "0x4444444444444444444444444444444444444444" }) }, "INCONSISTENT"],
    ["other recipient", { quote: providerQuote({ output: { ...providerQuote().output, recipient: "0x4444444444444444444444444444444444444444" } }) }, "INCONSISTENT"],
    ["other input amount", { quote: providerQuote({ input: { amount: "1", token: ETH } }) }, "INCONSISTENT"],
    ["other output token", { quote: providerQuote({ output: { ...providerQuote().output, token: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984" } }) }, "INCONSISTENT"],
    ["wrong chain", { quote: providerQuote({ chainId: 1 }) }, "INCONSISTENT"],
    ["different slippage", { quote: providerQuote({ slippage: 5 }) }, "INCONSISTENT"],
    ["minimum looser than slippage", { quote: providerQuote({ output: { ...providerQuote().output, minimumAmount: "46299434" } }) }, "INCONSISTENT"],
    ["minimum above output", { quote: providerQuote({ output: { ...providerQuote().output, minimumAmount: "46767108" } }) }, "INCONSISTENT"],
    ["exact-output quote", { quote: providerQuote({ tradeType: "EXACT_OUTPUT" }) }, "INCONSISTENT"],
  ] as [string, Parameters<typeof api>[0], string][])("fails closed on %s", async (_label, options, code) => {
    await expect(run(api(options))).rejects.toMatchObject({ code });
  });

  it("never echoes the API key in errors", async () => {
    const error = await run(api({ status: 401 })).catch((e: unknown) => e);
    expect(String((error as Error).message)).not.toContain("test-key");
  });
});
