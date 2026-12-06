import {
  decodeAbiParameters, decodeFunctionData, encodeAbiParameters, encodeFunctionData, parseAbi, parseAbiParameters, type Hex,
} from "viem";
import { sameAddress, UNISWAP_SEPOLIA } from "./config";

const ROUTER_ABI = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
/** Universal Router 2.1.2 commands (no allow-revert flag). */
const V4_SWAP = "10";
const SWEEP = "04";
/** v4-periphery actions: SWAP_EXACT_IN, SETTLE, TAKE. */
const REVIEWED_V4_ACTIONS = "0x070b0e";
const ZERO = "0x0000000000000000000000000000000000000000";
/**
 * The Trading API appends a fixed 22-byte tag ("unix" + 18 bytes) after the ABI-encoded
 * arguments (observed identically on /quote and /swap, 2026-12-06). The router never reads
 * past its encoded arguments. Exactly this shape is tolerated; any other trailing data fails.
 */
const TRADING_API_SUFFIX = /^756e6978[0-9a-f]{36}$/;

const V4_SWAP_INPUT = parseAbiParameters("bytes, bytes[]");
// v4-periphery ExactInputParams as used by Universal Router 2.1.2 (includes minHopPriceX36).
const EXACT_IN = parseAbiParameters(
  "(address currencyIn, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint256[] minHopPriceX36, uint128 amountIn, uint128 amountOutMinimum)",
);
const SETTLE_PARAMS = parseAbiParameters("address currency, uint256 amount, bool payerIsUser");
const TAKE_PARAMS = parseAbiParameters("address currency, address recipient, uint256 amount");
const SWEEP_PARAMS = parseAbiParameters("address token, address recipient, uint256 amountMin");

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
  | { ok: true; deadline: bigint; amountOutMinimum: bigint }
  | { ok: false; violations: string[] };

/**
 * Decode a Universal Router native-ETH swap and accept only the reviewed shape:
 * V4_SWAP[SWAP_EXACT_IN, SETTLE, TAKE] optionally followed by SWEEP(ETH) back to the sender.
 * Every layer is re-encoded and must match byte for byte, so ambiguous or padded encodings
 * fail. Unknown commands, actions, hooks or extra hops are rejected, never ignored.
 */
export function checkUniversalRouterSwap(tx: RouterTransaction, expected: ExpectedUniswapSwap): RouterCheck {
  const violations: string[] = [];
  const fail = (reason: string) => { violations.push(reason); return { ok: false as const, violations }; };

  if (!sameAddress(tx.to, UNISWAP_SEPOLIA.universalRouter)) fail("Target is not the allowlisted Universal Router.");
  if (tx.chainId !== UNISWAP_SEPOLIA.chainId) fail("Transaction is not for Ethereum Sepolia.");
  if (!sameAddress(tx.from, expected.from)) fail("Transaction sender is not the approved actor.");
  if (!/^(0|[1-9]\d*)$/.test(tx.value) || BigInt(tx.value) !== expected.amountIn) fail("Native value does not equal the approved amount.");
  if (!/^0x([0-9a-fA-F]{2})+$/.test(tx.data)) return fail("Calldata is missing or malformed.");

  let commands: Hex, inputs: readonly Hex[], deadline: bigint;
  try {
    ({ args: [commands, inputs, deadline] } = decodeFunctionData({ abi: ROUTER_ABI, data: tx.data as Hex }));
    const canonical = encodeFunctionData({ abi: ROUTER_ABI, functionName: "execute", args: [commands, inputs, deadline] }).toLowerCase();
    const data = tx.data.toLowerCase();
    if (data !== canonical && !(data.startsWith(canonical) && TRADING_API_SUFFIX.test(data.slice(canonical.length)))) {
      return fail("Calldata is not canonically encoded.");
    }
  } catch {
    return fail("Calldata is not a Universal Router execute call with a deadline.");
  }

  const codes = commands.slice(2).toLowerCase().match(/../g) ?? [];
  if (!(codes.length === 1 && codes[0] === V4_SWAP) && !(codes.length === 2 && codes[0] === V4_SWAP && codes[1] === SWEEP)) {
    return fail("Router commands are not the reviewed V4_SWAP[, SWEEP] sequence.");
  }
  if (inputs.length !== codes.length) return fail("Router inputs do not match the command count.");
  if (deadline <= expected.nowSeconds) fail("Router deadline has passed.");
  if (deadline > expected.latestDeadline) fail("Router deadline outlives the approval.");

  let amountOutMinimum = 0n;
  try {
    const [actions, params] = decodeAbiParameters(V4_SWAP_INPUT, inputs[0]);
    if (encodeAbiParameters(V4_SWAP_INPUT, [actions, params]).toLowerCase() !== inputs[0].toLowerCase()) return fail("V4_SWAP input is not canonically encoded.");
    if (actions.toLowerCase() !== REVIEWED_V4_ACTIONS || params.length !== 3) return fail("V4 actions are not the reviewed SWAP_EXACT_IN, SETTLE, TAKE sequence.");

    const [swap] = decodeAbiParameters(EXACT_IN, params[0]);
    if (encodeAbiParameters(EXACT_IN, [swap]).toLowerCase() !== params[0].toLowerCase()) return fail("Swap parameters are not canonically encoded.");
    if (!sameAddress(swap.currencyIn, UNISWAP_SEPOLIA.nativeEth)) fail("Swap input is not native ETH.");
    if (swap.path.length !== 1) fail("Only a single reviewed pool hop is allowed.");
    const hop = swap.path[0];
    if (!hop || !sameAddress(hop.intermediateCurrency, expected.tokenOut)) fail("Swap output token differs from the approval.");
    if (hop && (!sameAddress(hop.hooks, ZERO) || hop.hookData !== "0x")) fail("Pools with hooks are not allowed.");
    if (swap.minHopPriceX36.length !== 0) fail("Unexpected per-hop price limits.");
    if (swap.amountIn !== expected.amountIn) fail("Swap amount differs from the approval.");
    if (swap.amountOutMinimum < expected.minOut) fail("Encoded minimum output is looser than the approval.");
    amountOutMinimum = swap.amountOutMinimum;

    const settle = decodeAbiParameters(SETTLE_PARAMS, params[1]);
    if (encodeAbiParameters(SETTLE_PARAMS, settle).toLowerCase() !== params[1].toLowerCase()) return fail("Settle parameters are not canonically encoded.");
    const [settleCurrency, settleAmount, payerIsUser] = settle;
    if (!sameAddress(settleCurrency, UNISWAP_SEPOLIA.nativeEth) || !(settleAmount === 0n || settleAmount === expected.amountIn) || !payerIsUser) {
      fail("Settle step does not pay exactly the approved native input.");
    }

    const take = decodeAbiParameters(TAKE_PARAMS, params[2]);
    if (encodeAbiParameters(TAKE_PARAMS, take).toLowerCase() !== params[2].toLowerCase()) return fail("Take parameters are not canonically encoded.");
    const [takeCurrency, takeRecipient, takeAmount] = take;
    if (!sameAddress(takeCurrency, expected.tokenOut) || !sameAddress(takeRecipient, expected.recipient) || takeAmount !== 0n) {
      fail("Take step does not send the full output to the approved recipient.");
    }

    if (codes.length === 2) {
      const sweep = decodeAbiParameters(SWEEP_PARAMS, inputs[1]);
      if (encodeAbiParameters(SWEEP_PARAMS, sweep).toLowerCase() !== inputs[1].toLowerCase()) return fail("Sweep parameters are not canonically encoded.");
      const [sweepToken, sweepRecipient, sweepMin] = sweep;
      if (!sameAddress(sweepToken, UNISWAP_SEPOLIA.nativeEth) || !sameAddress(sweepRecipient, expected.from) || sweepMin !== 0n) {
        fail("Sweep step does not refund native ETH to the sender.");
      }
    }
  } catch {
    return fail("Router inputs could not be decoded as the reviewed v4 swap.");
  }

  return violations.length === 0 ? { ok: true, deadline, amountOutMinimum } : { ok: false, violations };
}
