import {
  decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters,
  type AbiParameter, type DecodeAbiParametersReturnType, type Hex,
} from "viem";
import { sameAddress, UNISWAP_SEPOLIA } from "./config";

const ROUTER_ABI = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
/** Universal Router 2.1.2 command bytes (no allow-revert flag). */
const V3_SWAP_EXACT_IN = "00";
const SWEEP = "04";
const WRAP_ETH = "0b";
const V4_SWAP = "10";
/** v4-periphery actions: SWAP_EXACT_IN, SETTLE, TAKE. */
const REVIEWED_V4_ACTIONS = "0x070b0e";
const ZERO = "0x0000000000000000000000000000000000000000";
/** Universal Router ActionConstants.ADDRESS_THIS: the router keeps wrapped WETH for the next command. */
const ROUTER_ITSELF = "0x0000000000000000000000000000000000000002";
/**
 * The Trading API appends a fixed 22-byte tag ("unix" + 18 bytes) after the ABI-encoded
 * arguments (observed on /quote and /swap, 2026-12-06). The router never reads past its
 * encoded arguments. Exactly this shape is tolerated; any other trailing data fails.
 */
const TRADING_API_SUFFIX = /^756e6978[0-9a-f]{36}$/;

const V4_SWAP_INPUT = parseAbiParameters("bytes, bytes[]");
// Universal Router 2.1.2 / v4-periphery layouts, including the minHopPriceX36 per-hop limits.
const EXACT_IN = parseAbiParameters(
  "(address currencyIn, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint256[] minHopPriceX36, uint128 amountIn, uint128 amountOutMinimum)",
);
const SETTLE_PARAMS = parseAbiParameters("address currency, uint256 amount, bool payerIsUser");
const TAKE_PARAMS = parseAbiParameters("address currency, address recipient, uint256 amount");
const SWEEP_PARAMS = parseAbiParameters("address token, address recipient, uint256 amountMin");
const WRAP_PARAMS = parseAbiParameters("address recipient, uint256 amountMin");
const V3_PARAMS = parseAbiParameters("address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser, uint256[] minHopPriceX36");

export type RouterTransaction = { to: string; from: string; data: string; value: string; chainId: number };

export type ExpectedUniswapSwap = {
  from: string;
  recipient: string;
  tokenOut: string;
  amountIn: bigint;
  /** Approved floor; the encoded on-chain minimum must be at least this. */
  minOut: bigint;
  /** Unix seconds: the transaction must not stay valid beyond the approval. */
  latestDeadline: bigint;
  nowSeconds: bigint;
};

export type RouterCheck =
  | { ok: true; route: "V4" | "V3"; deadline: bigint; amountOutMinimum: bigint }
  | { ok: false; violations: string[] };

type Decoded = { commands: Hex; inputs: readonly Hex[]; deadline: bigint; suffix: string };

/** Decode execute(); only canonical encoding, optionally followed by the exact provider tag. */
function decodeExecute(data: string): Decoded | null {
  if (!/^0x([0-9a-fA-F]{2})+$/.test(data)) return null;
  try {
    const { args: [commands, inputs, deadline] } = decodeFunctionData({ abi: ROUTER_ABI, data: data as Hex });
    const canonical = encodeFunctionData({ abi: ROUTER_ABI, functionName: "execute", args: [commands, inputs, deadline] }).toLowerCase();
    const lower = data.toLowerCase();
    const suffix = lower.slice(canonical.length);
    if (!lower.startsWith(canonical) || (suffix !== "" && !TRADING_API_SUFFIX.test(suffix))) return null;
    return { commands, inputs, deadline, suffix };
  } catch {
    return null;
  }
}

/** Decode one ABI value and require that re-encoding reproduces the exact bytes. */
function strict<const T extends readonly AbiParameter[]>(params: T, data: Hex): DecodeAbiParametersReturnType<T> {
  const values = decodeAbiParameters(params, data);
  if (encodeAbiParameters(params, values as never).toLowerCase() !== data.toLowerCase()) throw new Error("non-canonical");
  return values;
}

/**
 * Shorten (never extend) the router deadline to the approval's expiry. The Trading API sets
 * its own default deadline and ignores the requested one, so the server tightens it after a
 * full canonical decode. Anything that does not decode is returned unchanged and later fails.
 */
export function tightenRouterDeadline(data: string, latestDeadline: bigint): string {
  const decoded = decodeExecute(data);
  if (!decoded || decoded.deadline <= latestDeadline) return data;
  return encodeFunctionData({ abi: ROUTER_ABI, functionName: "execute", args: [decoded.commands, decoded.inputs, latestDeadline] }) + decoded.suffix;
}

/**
 * Decode a Universal Router native-ETH swap and accept only the two reviewed shapes:
 *  - V4: V4_SWAP[SWAP_EXACT_IN, SETTLE, TAKE], optionally followed by SWEEP(ETH) to the sender;
 *  - V3: WRAP_ETH(router, amountIn) then V3_SWAP_EXACT_IN(WETH -> fee -> tokenOut).
 * Each layer must re-encode byte for byte. Unknown commands, actions, hooks, extra hops or
 * per-hop limits are rejected, never ignored.
 */
export function checkUniversalRouterSwap(tx: RouterTransaction, expected: ExpectedUniswapSwap): RouterCheck {
  const violations: string[] = [];
  const fail = (reason: string) => { violations.push(reason); return { ok: false as const, violations }; };

  if (!sameAddress(tx.to, UNISWAP_SEPOLIA.universalRouter)) fail("Target is not the allowlisted Universal Router.");
  if (tx.chainId !== UNISWAP_SEPOLIA.chainId) fail("Transaction is not for Ethereum Sepolia.");
  if (!sameAddress(tx.from, expected.from)) fail("Transaction sender is not the approved actor.");
  if (!/^(0|[1-9]\d*)$/.test(tx.value) || BigInt(tx.value) !== expected.amountIn) fail("Native value does not equal the approved amount.");
  const decoded = decodeExecute(tx.data);
  if (!decoded) return fail("Calldata is not a canonical Universal Router execute call.");
  const { inputs, deadline } = decoded;
  if (deadline <= expected.nowSeconds) fail("Router deadline has passed.");
  if (deadline > expected.latestDeadline) fail("Router deadline outlives the approval.");

  const codes = (decoded.commands.slice(2).toLowerCase().match(/../g) ?? []).join(",");
  if (inputs.length !== codes.split(",").length) return fail("Router inputs do not match the command count.");

  let amountOutMinimum: bigint;
  let route: "V4" | "V3";
  try {
    if (codes === V4_SWAP || codes === `${V4_SWAP},${SWEEP}`) {
      route = "V4";
      amountOutMinimum = checkV4(inputs, expected, fail);
    } else if (codes === `${WRAP_ETH},${V3_SWAP_EXACT_IN}`) {
      route = "V3";
      amountOutMinimum = checkV3(inputs, expected, fail);
    } else {
      return fail("Router commands are not a reviewed swap sequence.");
    }
  } catch {
    return fail("Router inputs are not the canonically encoded reviewed swap.");
  }
  if (amountOutMinimum < expected.minOut) fail("Encoded minimum output is looser than the approval.");
  return violations.length === 0 ? { ok: true, route, deadline, amountOutMinimum } : { ok: false, violations };
}

function checkV4(inputs: readonly Hex[], expected: ExpectedUniswapSwap, fail: (reason: string) => unknown): bigint {
  const [actions, params] = strict(V4_SWAP_INPUT, inputs[0]);
  if (actions.toLowerCase() !== REVIEWED_V4_ACTIONS || params.length !== 3) {
    fail("V4 actions are not the reviewed SWAP_EXACT_IN, SETTLE, TAKE sequence.");
    return 0n;
  }
  const [swap] = strict(EXACT_IN, params[0]);
  if (!sameAddress(swap.currencyIn, UNISWAP_SEPOLIA.nativeEth)) fail("Swap input is not native ETH.");
  if (swap.path.length !== 1) fail("Only a single reviewed pool hop is allowed.");
  const hop = swap.path[0];
  if (!hop || !sameAddress(hop.intermediateCurrency, expected.tokenOut)) fail("Swap output token differs from the approval.");
  if (hop && (!sameAddress(hop.hooks, ZERO) || hop.hookData !== "0x")) fail("Pools with hooks are not allowed.");
  if (swap.minHopPriceX36.length !== 0) fail("Unexpected per-hop price limits.");
  if (swap.amountIn !== expected.amountIn) fail("Swap amount differs from the approval.");

  const [settleCurrency, settleAmount, payerIsUser] = strict(SETTLE_PARAMS, params[1]);
  if (!sameAddress(settleCurrency, UNISWAP_SEPOLIA.nativeEth) || !(settleAmount === 0n || settleAmount === expected.amountIn) || !payerIsUser) {
    fail("Settle step does not pay exactly the approved native input.");
  }
  const [takeCurrency, takeRecipient, takeAmount] = strict(TAKE_PARAMS, params[2]);
  if (!sameAddress(takeCurrency, expected.tokenOut) || !sameAddress(takeRecipient, expected.recipient) || takeAmount !== 0n) {
    fail("Take step does not send the full output to the approved recipient.");
  }
  if (inputs.length === 2) {
    const [sweepToken, sweepRecipient, sweepMin] = strict(SWEEP_PARAMS, inputs[1]);
    if (!sameAddress(sweepToken, UNISWAP_SEPOLIA.nativeEth) || !sameAddress(sweepRecipient, expected.from) || sweepMin !== 0n) {
      fail("Sweep step does not refund native ETH to the sender.");
    }
  }
  return swap.amountOutMinimum;
}

function checkV3(inputs: readonly Hex[], expected: ExpectedUniswapSwap, fail: (reason: string) => unknown): bigint {
  const [wrapRecipient, wrapAmount] = strict(WRAP_PARAMS, inputs[0]);
  if (!sameAddress(wrapRecipient, ROUTER_ITSELF) || wrapAmount !== expected.amountIn) fail("Wrap step does not wrap exactly the approved ETH inside the router.");
  const [recipient, amountIn, amountOutMin, path, payerIsUser, minHopPriceX36] = strict(V3_PARAMS, inputs[1]);
  if (!sameAddress(recipient, expected.recipient)) fail("V3 swap output does not go to the approved recipient.");
  if (amountIn !== expected.amountIn) fail("Swap amount differs from the approval.");
  if (payerIsUser) fail("V3 swap must spend the router's wrapped ETH, not pull user tokens.");
  if (minHopPriceX36.length !== 0) fail("Unexpected per-hop price limits.");
  // Single hop: tokenIn (20 bytes) + fee (3 bytes) + tokenOut (20 bytes).
  const raw = path.slice(2).toLowerCase();
  if (raw.length !== 86) fail("Only a single reviewed v3 pool hop is allowed.");
  else {
    const fee = Number.parseInt(raw.slice(40, 46), 16);
    if (!sameAddress(`0x${raw.slice(0, 40)}`, UNISWAP_SEPOLIA.weth)) fail("V3 path does not start from WETH.");
    if (!(UNISWAP_SEPOLIA.v3FeeTiers as readonly number[]).includes(fee)) fail("V3 fee tier is not a standard tier.");
    if (!sameAddress(`0x${raw.slice(46)}`, expected.tokenOut)) fail("Swap output token differs from the approval.");
  }
  return amountOutMin;
}
