import { describe, expect, it } from "vitest";
import { encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, type Hex } from "viem";
import { checkUniversalRouterSwap, tightenRouterDeadline, type ExpectedUniswapSwap, type RouterTransaction } from "@/modules/web3/uniswap/router-actions";
import { CAPTURED_SEPOLIA_SWAP, CAPTURED_SEPOLIA_V3_SWAP } from "../fixtures/uniswap-sepolia";

const ROUTER = "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3";
const ETH = "0x0000000000000000000000000000000000000000";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
const USER = "0x3333333333333333333333333333333333333333";
const OTHER = "0x4444444444444444444444444444444444444444";
const AMOUNT = 1_000_000_000_000_000n;
const MIN = 46_299_435n;
const DEADLINE = 1_796_528_030n;
const SUFFIX = "756e6978000001a2494ec9a38000a61382dcc5940100";

const abi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
const EXACT_IN = parseAbiParameters(
  "(address currencyIn, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint256[] minHopPriceX36, uint128 amountIn, uint128 amountOutMinimum)",
);

type Parts = {
  commands: Hex; actions: Hex; currencyIn: Hex; hops: { intermediateCurrency: Hex; fee: number; tickSpacing: number; hooks: Hex; hookData: Hex }[];
  minHop: bigint[]; amountIn: bigint; amountOutMinimum: bigint; settle: [Hex, bigint, boolean]; take: [Hex, Hex, bigint];
  sweep: [Hex, Hex, bigint]; deadline: bigint; extra?: Hex[];
};
const base: Parts = {
  commands: "0x1004", actions: "0x070b0e", currencyIn: ETH,
  hops: [{ intermediateCurrency: USDC, fee: 3000, tickSpacing: 60, hooks: ETH, hookData: "0x" }],
  minHop: [], amountIn: AMOUNT, amountOutMinimum: MIN, settle: [ETH, 0n, true], take: [USDC, USER, 0n], sweep: [ETH, USER, 0n], deadline: DEADLINE,
};

function calldata(patch: Partial<Parts> = {}): Hex {
  const p = { ...base, ...patch };
  const params = [
    encodeAbiParameters(EXACT_IN, [{ currencyIn: p.currencyIn, path: p.hops, minHopPriceX36: p.minHop, amountIn: p.amountIn, amountOutMinimum: p.amountOutMinimum }]),
    encodeAbiParameters(parseAbiParameters("address, uint256, bool"), p.settle),
    encodeAbiParameters(parseAbiParameters("address, address, uint256"), p.take),
    ...(p.extra ?? []),
  ];
  const inputs: Hex[] = [encodeAbiParameters(parseAbiParameters("bytes, bytes[]"), [p.actions, params])];
  if (p.commands.length > 4) inputs.push(encodeAbiParameters(parseAbiParameters("address, address, uint256"), p.sweep));
  return encodeFunctionData({ abi, functionName: "execute", args: [p.commands, inputs, p.deadline] });
}

const tx = (patch: Partial<RouterTransaction> = {}, parts: Partial<Parts> = {}): RouterTransaction =>
  ({ to: ROUTER, from: USER, value: AMOUNT.toString(), chainId: 11155111, data: calldata(parts), ...patch });
const expected: ExpectedUniswapSwap = { from: USER, recipient: USER, tokenOut: USDC, amountIn: AMOUNT, minOut: MIN, latestDeadline: DEADLINE, nowSeconds: DEADLINE - 600n };

describe("Universal Router swap decoding", () => {
  it("accepts the real Trading API calldata captured on Sepolia", () => {
    const c = CAPTURED_SEPOLIA_SWAP;
    const result = checkUniversalRouterSwap({ to: c.to, from: c.from, value: c.value, chainId: c.chainId, data: c.data },
      { from: c.from, recipient: c.from, tokenOut: c.tokenOut, amountIn: AMOUNT, minOut: c.minOut, latestDeadline: c.deadline, nowSeconds: c.deadline - 600n });
    expect(result).toEqual({ ok: true, route: "V4", deadline: c.deadline, amountOutMinimum: c.minOut });
  });

  it("accepts the reviewed shape with and without the ETH refund sweep", () => {
    expect(checkUniversalRouterSwap(tx(), expected)).toMatchObject({ ok: true, amountOutMinimum: MIN });
    expect(checkUniversalRouterSwap(tx({}, { commands: "0x10" }), expected)).toMatchObject({ ok: true });
    expect(checkUniversalRouterSwap(tx({}, { amountOutMinimum: MIN + 5n }), expected)).toMatchObject({ ok: true, amountOutMinimum: MIN + 5n });
    expect(checkUniversalRouterSwap(tx({}, { settle: [ETH, AMOUNT, true] }), expected)).toMatchObject({ ok: true });
  });

  it("tolerates only the exact Trading API tag after the arguments", () => {
    expect(checkUniversalRouterSwap(tx({ data: calldata() + SUFFIX }), expected)).toMatchObject({ ok: true });
    expect(checkUniversalRouterSwap(tx({ data: calldata() + SUFFIX + "00" }), expected)).toMatchObject({ ok: false });
    expect(checkUniversalRouterSwap(tx({ data: calldata() + "deadbeef" }), expected)).toMatchObject({ ok: false });
  });

  it.each([
    ["wrong router", { to: OTHER }, {}],
    ["wrong chain", { chainId: 1 }, {}],
    ["wrong sender", { from: OTHER }, {}],
    ["value differs", { value: (AMOUNT + 1n).toString() }, {}],
    ["empty calldata", { data: "0x" }, {}],
    ["other function", { data: "0x12345678" }, {}],
    ["allow-revert flag", {}, { commands: "0x90" }],
    ["unknown command", {}, { commands: "0x1005" }],
    ["extra command", {}, { commands: "0x100404" }],
    ["sweep only", {}, { commands: "0x04" }],
    ["deadline passed", {}, { deadline: DEADLINE - 600n }],
    ["deadline beyond approval", {}, { deadline: DEADLINE + 1n }],
    ["unknown v4 action", {}, { actions: "0x070b0f" }],
    ["extra v4 action", {}, { actions: "0x070b0e14", extra: [encodeAbiParameters(parseAbiParameters("address, address, uint256"), [USDC, OTHER, 0n])] }],
    ["ERC-20 input", {}, { currencyIn: USDC }],
    ["wrong output token", {}, { hops: [{ ...base.hops[0], intermediateCurrency: OTHER }] }],
    ["two hops", {}, { hops: [base.hops[0], { ...base.hops[0], intermediateCurrency: USDC }] }],
    ["hooked pool", {}, { hops: [{ ...base.hops[0], hooks: OTHER }] }],
    ["hook data", {}, { hops: [{ ...base.hops[0], hookData: "0x01" }] }],
    ["per-hop price limits", {}, { minHop: [1n] }],
    ["swap amount differs", {}, { amountIn: AMOUNT - 1n }],
    ["looser minimum", {}, { amountOutMinimum: MIN - 1n }],
    ["settle other currency", {}, { settle: [USDC, 0n, true] }],
    ["settle partial amount", {}, { settle: [ETH, 1n, true] }],
    ["settle not by user", {}, { settle: [ETH, 0n, false] }],
    ["take to other recipient", {}, { take: [USDC, OTHER, 0n] }],
    ["take other token", {}, { take: [OTHER, USER, 0n] }],
    ["take fixed amount", {}, { take: [USDC, USER, 1n] }],
    ["sweep to other recipient", {}, { sweep: [ETH, OTHER, 0n] }],
    ["sweep a token", {}, { sweep: [USDC, USER, 0n] }],
  ] as [string, Partial<RouterTransaction>, Partial<Parts>][])("rejects %s", (_label, txPatch, parts) => {
    expect(checkUniversalRouterSwap(tx(txPatch, parts), expected)).toMatchObject({ ok: false });
  });

  it("rejects a non-canonical (padded) encoding even when it decodes", () => {
    const data = calldata();
    // Point the commands offset past an inserted zero word: still decodable, not canonical.
    const head = data.slice(0, 10);
    const words = data.slice(10).match(/.{64}/g)!;
    const shifted = BigInt("0x" + words[0]) + 32n;
    const tampered = (head + shifted.toString(16).padStart(64, "0") +
      (BigInt("0x" + words[1]) + 32n).toString(16).padStart(64, "0") + words[2] + "0".repeat(64) + words.slice(3).join("")) as Hex;
    expect(checkUniversalRouterSwap(tx({ data: tampered }), expected)).toMatchObject({ ok: false });
  });
});

const WETH = "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14";
type V3Parts = { wrap: [Hex, bigint]; recipient: Hex; amountIn: bigint; amountOutMin: bigint; path: Hex; payerIsUser: boolean; minHop: bigint[]; commands: Hex; deadline: bigint };
const v3Base: V3Parts = {
  wrap: ["0x0000000000000000000000000000000000000002", AMOUNT], recipient: USER, amountIn: AMOUNT, amountOutMin: MIN,
  path: `0x${WETH.slice(2)}000bb8${USDC.slice(2)}` as Hex, payerIsUser: false, minHop: [], commands: "0x0b00", deadline: DEADLINE,
};
function v3calldata(patch: Partial<V3Parts> = {}): Hex {
  const p = { ...v3Base, ...patch };
  const inputs: Hex[] = [
    encodeAbiParameters(parseAbiParameters("address, uint256"), p.wrap),
    encodeAbiParameters(parseAbiParameters("address, uint256, uint256, bytes, bool, uint256[]"), [p.recipient, p.amountIn, p.amountOutMin, p.path, p.payerIsUser, p.minHop]),
  ];
  return encodeFunctionData({ abi, functionName: "execute", args: [p.commands, inputs, p.deadline] });
}

describe("Universal Router v3 route", () => {
  it("accepts the real v3 calldata captured on Sepolia", () => {
    const c = CAPTURED_SEPOLIA_V3_SWAP;
    const result = checkUniversalRouterSwap({ to: c.to, from: c.from, value: c.value, chainId: c.chainId, data: c.data },
      { from: c.from, recipient: c.from, tokenOut: c.tokenOut, amountIn: AMOUNT, minOut: c.minOut, latestDeadline: c.deadline, nowSeconds: c.deadline - 600n });
    expect(result).toEqual({ ok: true, route: "V3", deadline: c.deadline, amountOutMinimum: c.minOut });
  });

  it("accepts every standard fee tier", () => {
    for (const fee of ["000064", "0001f4", "000bb8", "002710"]) {
      expect(checkUniversalRouterSwap(tx({ data: v3calldata({ path: `0x${WETH.slice(2)}${fee}${USDC.slice(2)}` as Hex }) }), expected)).toMatchObject({ ok: true, route: "V3" });
    }
  });

  it.each([
    ["wrap to someone else", { wrap: [OTHER, AMOUNT] }],
    ["wrap partial amount", { wrap: ["0x0000000000000000000000000000000000000002", AMOUNT - 1n] }],
    ["output to someone else", { recipient: OTHER }],
    ["swap amount differs", { amountIn: AMOUNT - 1n }],
    ["looser minimum", { amountOutMin: MIN - 1n }],
    ["pull user tokens", { payerIsUser: true }],
    ["per-hop limits", { minHop: [1n] }],
    ["path not from WETH", { path: `0x${OTHER.slice(2)}000bb8${USDC.slice(2)}` }],
    ["wrong output token", { path: `0x${WETH.slice(2)}000bb8${OTHER.slice(2)}` }],
    ["non-standard fee", { path: `0x${WETH.slice(2)}000bb9${USDC.slice(2)}` }],
    ["two hops", { path: `0x${WETH.slice(2)}000bb8${OTHER.slice(2)}000bb8${USDC.slice(2)}` }],
    ["reversed command order", { commands: "0x000b" }],
    ["v3 plus sweep", { commands: "0x0b0004" }],
  ] as [string, Partial<V3Parts>][])("rejects %s", (_label, parts) => {
    expect(checkUniversalRouterSwap(tx({ data: v3calldata(parts) }), expected)).toMatchObject({ ok: false });
  });
});

describe("router deadline tightening", () => {
  it("shortens a later provider deadline and keeps the provider tag", () => {
    const data = calldata({ deadline: DEADLINE + 1200n }) + SUFFIX;
    const tightened = tightenRouterDeadline(data, DEADLINE);
    expect(tightened.endsWith(SUFFIX)).toBe(true);
    expect(checkUniversalRouterSwap(tx({ data: tightened }), expected)).toMatchObject({ ok: true, deadline: DEADLINE });
    expect(tightened).toBe(calldata() + SUFFIX);
  });

  it("never extends an earlier deadline", () => {
    const data = calldata({ deadline: DEADLINE - 60n });
    expect(tightenRouterDeadline(data, DEADLINE)).toBe(data);
  });

  it("leaves undecodable or non-canonical data unchanged so the check fails", () => {
    expect(tightenRouterDeadline("0x1234", DEADLINE)).toBe("0x1234");
    const tampered = calldata({ deadline: DEADLINE + 1200n }) + "00";
    expect(tightenRouterDeadline(tampered, DEADLINE)).toBe(tampered);
    expect(checkUniversalRouterSwap(tx({ data: tampered }), expected)).toMatchObject({ ok: false });
  });

  it("tightens the real provider calldata to an earlier approval", () => {
    const c = CAPTURED_SEPOLIA_V3_SWAP;
    const tightened = tightenRouterDeadline(c.data, c.deadline - 1500n);
    expect(checkUniversalRouterSwap({ to: c.to, from: c.from, value: c.value, chainId: c.chainId, data: tightened },
      { from: c.from, recipient: c.from, tokenOut: c.tokenOut, amountIn: AMOUNT, minOut: c.minOut, latestDeadline: c.deadline - 1500n, nowSeconds: c.deadline - 1800n }))
      .toMatchObject({ ok: true, route: "V3", deadline: c.deadline - 1500n });
  });
});
