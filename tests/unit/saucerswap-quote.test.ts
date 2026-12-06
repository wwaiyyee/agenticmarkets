import { describe, expect, it, vi } from "vitest";
import { encodeFunctionResult, parseAbi, type Hex } from "viem";
import { SwapQuoteSchema } from "@/shared/schemas";
import type { TradeRequest } from "@/shared/types";
import { entityToEvmAddress, evmAddressToEntity } from "@/modules/web3/saucerswap/config";
import { quoteSaucerSwap } from "@/modules/web3/saucerswap/quote";
import { fixtureHederaTradeRequest, fixtureSepoliaTradeRequest } from "../fixtures/contracts";

const ABI = parseAbi([
  "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)",
  "function getPair(address tokenA, address tokenB) view returns (address pair)",
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function token0() view returns (address)",
]);
const WHBAR = entityToEvmAddress("0.0.15058");
const SAUCE = entityToEvmAddress("0.0.1183558");
const PAIR = "0xfe7cc3ceb7b1128bfc3889184e2d5561bf74bfb3";
// Reserve values shaped like the 2026-12-06 Testnet observation; deterministic test inputs only.
const RESERVE_WHBAR = 7617960132954n;
const RESERVE_SAUCE = 4255189622689n;
const request: TradeRequest = { ...fixtureHederaTradeRequest, tokenOut: "0.0.1183558", amountIn: "100000000", slippageBps: 100 };
const NOW = Date.parse("2026-12-06T03:00:00.000Z");

function mirror(options: { pair?: Hex; amountOut?: bigint; whbarFirst?: boolean; fail?: "status" | "malformed" } = {}) {
  const whbarFirst = options.whbarFirst ?? true;
  return vi.fn<typeof fetch>(async (_url, init) => {
    if (options.fail === "status") return { ok: false, status: 400, json: async () => ({}) } as Response;
    if (options.fail === "malformed") return { ok: true, status: 200, json: async () => ({ result: "zz" }) } as Response;
    const { data } = JSON.parse(String(init?.body)) as { data: Hex };
    const selector = data.slice(0, 10);
    let result: Hex;
    if (selector === "0xe6a43905") result = encodeFunctionResult({ abi: ABI, functionName: "getPair", result: options.pair ?? PAIR });
    else if (selector === "0x0902f1ac") result = encodeFunctionResult({ abi: ABI, functionName: "getReserves", result: whbarFirst ? [RESERVE_WHBAR, RESERVE_SAUCE, 1796496767] : [RESERVE_SAUCE, RESERVE_WHBAR, 1796496767] });
    else if (selector === "0x0dfe1681") result = encodeFunctionResult({ abi: ABI, functionName: "token0", result: whbarFirst ? WHBAR : SAUCE });
    else if (selector === "0xd06ca61f") result = encodeFunctionResult({ abi: ABI, functionName: "getAmountsOut", result: [100000000n, options.amountOut ?? 55689035n] });
    else throw new Error(`unexpected selector ${selector}`);
    return { ok: true, status: 200, json: async () => ({ result }) } as Response;
  });
}

describe("SaucerSwap V1 Testnet quote", () => {
  it("returns a LIVE, schema-valid quote cross-checked against pair reserves", async () => {
    const fetchFn = mirror();
    const quote = await quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn, now: () => NOW });
    expect(SwapQuoteSchema.parse(quote)).toEqual(quote);
    expect(quote).toMatchObject({
      provenance: "LIVE", network: "hedera-testnet", provider: "saucerswap-v1", actor: "0.0.7777", tokenIn: "HBAR", tokenOut: "0.0.1183558",
      amountIn: "100000000", expectedOut: "55689035", minOut: "55132144", priceImpactBps: 0, feeAmount: "300000",
      createdAt: "2026-12-06T03:00:00.000Z", expiresAt: "2026-12-06T03:03:00.000Z",
    });
    expect(fetchFn.mock.calls.every(([url, init]) => url === "https://testnet.mirrornode.hedera.com/api/v1/contracts/call" && init?.method === "POST" && init.redirect === "error")).toBe(true);
  });

  it("produces the same route digest for the same pool state", async () => {
    const a = await quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror(), now: () => NOW });
    const b = await quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror(), now: () => NOW + 5 });
    expect(a.routeDigest).toBe(b.routeDigest);
    expect(a.quoteId).not.toBe(b.quoteId);
  });

  it("handles either token order in the pair", async () => {
    await expect(quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror({ whbarFirst: false }), now: () => NOW })).resolves.toMatchObject({ expectedOut: "55689035" });
  });

  it.each([
    ["non-HBAR input", { ...request, tokenIn: "0.0.15058" }],
    ["non-allowlisted output", { ...request, tokenOut: "0.0.999999" }],
    ["Sepolia request", fixtureSepoliaTradeRequest],
  ])("rejects %s before any network call", async (_label, input) => {
    const fetchFn = mirror();
    await expect(quoteSaucerSwap(input as TradeRequest, { actor: "0.0.7777", fetchFn })).rejects.toMatchObject({ code: "UNSUPPORTED" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects an EVM or missing trading actor", async () => {
    await expect(quoteSaucerSwap(request, { actor: "0x1111111111111111111111111111111111111111", fetchFn: mirror() })).rejects.toMatchObject({ code: "UNSUPPORTED" });
  });

  it("reports a missing pair as no liquidity", async () => {
    await expect(quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror({ pair: "0x0000000000000000000000000000000000000000" }) })).rejects.toMatchObject({ code: "NO_LIQUIDITY" });
  });

  it("fails closed when the router disagrees with the reserves", async () => {
    await expect(quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror({ amountOut: 56_100_000n }) })).rejects.toMatchObject({ code: "INCONSISTENT" });
    await expect(quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror({ amountOut: 1n }) })).rejects.toMatchObject({ code: "INCONSISTENT" });
  });

  it.each(["status", "malformed"] as const)("reports a %s mirror response as unavailable", async fail => {
    await expect(quoteSaucerSwap(request, { actor: "0.0.7777", fetchFn: mirror({ fail }) })).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("converts between entity IDs and long-zero addresses only", () => {
    expect(entityToEvmAddress("0.0.15058")).toBe("0x0000000000000000000000000000000000003ad2");
    expect(evmAddressToEntity("0x0000000000000000000000000000000000003ad2")).toBe("0.0.15058");
    expect(() => evmAddressToEntity(PAIR)).toThrow();
    expect(() => entityToEvmAddress("1.2.3")).toThrow();
  });
});
