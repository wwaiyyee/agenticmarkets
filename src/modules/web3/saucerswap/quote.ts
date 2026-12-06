import { randomUUID } from "node:crypto";
import { decodeFunctionResult, encodeFunctionData, parseAbi, type Hex } from "viem";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { TradeRequestSchema } from "@/shared/schemas";
import type { SwapQuote, TradeRequest } from "@/shared/types";
import { HCS_TESTNET_MIRROR } from "../hedera/mirror";
import { entityToEvmAddress, SAUCERSWAP_TESTNET } from "./config";

const ROUTER_ABI = parseAbi(["function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[] amounts)"]);
const FACTORY_ABI = parseAbi(["function getPair(address tokenA, address tokenB) view returns (address pair)"]);
const PAIR_ABI = parseAbi([
  "function getReserves() view returns (uint112 reserve0, uint112 reserve1, uint32 blockTimestampLast)",
  "function token0() view returns (address)",
]);

/** Router output may drift from our own reserve math only by rounding, not by a different pool state. */
const MAX_ROUTER_DEVIATION_BPS = 50n;
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

export class QuoteError extends Error {
  readonly code: "UNSUPPORTED" | "UNAVAILABLE" | "NO_LIQUIDITY" | "INCONSISTENT";
  constructor(code: QuoteError["code"]) {
    super(`SaucerSwap quote ${code.toLowerCase().replaceAll("_", " ")}`);
    this.name = "QuoteError";
    this.code = code;
  }
}

/** Free, read-only EVM simulation through the public Testnet mirror. Never signs or submits. */
async function mirrorCall(to: Hex, data: Hex, fetchFn: typeof fetch): Promise<Hex> {
  let body: unknown;
  try {
    const response = await fetchFn(`${HCS_TESTNET_MIRROR}/api/v1/contracts/call`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ to, data, estimate: false, block: "latest" }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error();
    body = await response.json();
  } catch {
    throw new QuoteError("UNAVAILABLE");
  }
  const result = (body as { result?: unknown })?.result;
  if (typeof result !== "string" || !/^0x([0-9a-fA-F]{2})*$/.test(result)) throw new QuoteError("UNAVAILABLE");
  return result as Hex;
}

export type SaucerSwapQuoteOptions = {
  /** Project trading account that would execute an approved swap (never the audit payer). */
  actor: string;
  fetchFn?: typeof fetch;
  now?: () => number;
  ttlSeconds?: number;
};


/**
 * Long enough for the ~20 s analysis, owner review and the HCS decision receipt. The guard re-checks
 * quote and intent expiry right before signing, and minOut plus the on-chain deadline bound price movement.
 */
export const SAUCERSWAP_QUOTE_TTL_SECONDS = 120;
/**
 * HBAR -> allowlisted token quote on SaucerSwap V1 (Hedera Testnet). The router result is
 * cross-checked against the pair's reserves; any disagreement fails closed. A quote is a
 * preview with an expiry, never an execution right.
 */
export async function quoteSaucerSwap(input: TradeRequest, options: SaucerSwapQuoteOptions): Promise<SwapQuote> {
  const request = TradeRequestSchema.parse(input);
  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now;
  const config = SAUCERSWAP_TESTNET;
  if (request.network !== "hedera-testnet" || request.tokenIn !== "HBAR" ||
      !(config.allowedTokenOut as readonly string[]).includes(request.tokenOut) || !/^0\.0\.[1-9]\d*$/.test(options.actor)) {
    throw new QuoteError("UNSUPPORTED");
  }

  const whbar = entityToEvmAddress(config.whbarToken);
  const tokenOut = entityToEvmAddress(request.tokenOut);
  const amountIn = BigInt(request.amountIn);

  const pairHex = await mirrorCall(entityToEvmAddress(config.factoryV1),
    encodeFunctionData({ abi: FACTORY_ABI, functionName: "getPair", args: [whbar, tokenOut] }), fetchFn);
  const pair = decodeFunctionResult({ abi: FACTORY_ABI, functionName: "getPair", data: pairHex });
  if (pair.toLowerCase() === ZERO_ADDRESS) throw new QuoteError("NO_LIQUIDITY");

  const [reservesHex, token0Hex, amountsHex] = await Promise.all([
    mirrorCall(pair, encodeFunctionData({ abi: PAIR_ABI, functionName: "getReserves" }), fetchFn),
    mirrorCall(pair, encodeFunctionData({ abi: PAIR_ABI, functionName: "token0" }), fetchFn),
    mirrorCall(entityToEvmAddress(config.routerV1),
      encodeFunctionData({ abi: ROUTER_ABI, functionName: "getAmountsOut", args: [amountIn, [whbar, tokenOut]] }), fetchFn),
  ]);
  const [reserve0, reserve1, reservesUpdatedAt] = decodeFunctionResult({ abi: PAIR_ABI, functionName: "getReserves", data: reservesHex });
  const token0 = decodeFunctionResult({ abi: PAIR_ABI, functionName: "token0", data: token0Hex });
  const amounts = decodeFunctionResult({ abi: ROUTER_ABI, functionName: "getAmountsOut", data: amountsHex });

  const whbarIsToken0 = token0.toLowerCase() === whbar.toLowerCase();
  const [reserveIn, reserveOut] = whbarIsToken0 ? [reserve0, reserve1] : [reserve1, reserve0];
  if (reserveIn === 0n || reserveOut === 0n || amounts.length !== 2 || amounts[0] !== amountIn) throw new QuoteError("NO_LIQUIDITY");
  const expectedOut = amounts[1];
  if (expectedOut === 0n) throw new QuoteError("NO_LIQUIDITY");

  // Constant-product output with the pair fee, then the same output at the pre-trade spot price.
  const feeFactor = 10_000n - BigInt(config.lpFeeBps);
  const amountInAfterFee = amountIn * feeFactor;
  const formulaOut = (amountInAfterFee * reserveOut) / (reserveIn * 10_000n + amountInAfterFee);
  const spotOutAfterFee = (amountInAfterFee * reserveOut) / (reserveIn * 10_000n);
  const deviation = formulaOut > expectedOut ? formulaOut - expectedOut : expectedOut - formulaOut;
  if (formulaOut === 0n || deviation * 10_000n > formulaOut * MAX_ROUTER_DEVIATION_BPS) throw new QuoteError("INCONSISTENT");

  const priceImpactBps = Number(((spotOutAfterFee - expectedOut) * 10_000n) / spotOutAfterFee);
  const minOut = (expectedOut * BigInt(10_000 - request.slippageBps)) / 10_000n;
  if (minOut === 0n) throw new QuoteError("NO_LIQUIDITY");
  const feeTinybars = (amountIn * BigInt(config.lpFeeBps)) / 10_000n;

  const createdAt = now();
  const route = {
    provider: "saucerswap-v1", network: "hedera-testnet", router: config.routerV1, path: [config.whbarToken, request.tokenOut],
    pair: pair.toLowerCase(), amountIn: request.amountIn, expectedOut: expectedOut.toString(),
    reserveIn: reserveIn.toString(), reserveOut: reserveOut.toString(), reservesUpdatedAt: reservesUpdatedAt.toString(),
  };
  return {
    quoteId: randomUUID(),
    provenance: "LIVE",
    network: "hedera-testnet",
    provider: "saucerswap-v1",
    routeSummary: `HBAR -> ${config.tokens[request.tokenOut as keyof typeof config.tokens].symbol} via SaucerSwap V1 router ${config.routerV1} (WHBAR ${config.whbarToken})`,
    actor: options.actor,
    tokenIn: "HBAR",
    tokenOut: request.tokenOut,
    amountIn: request.amountIn,
    expectedOut: expectedOut.toString(),
    minOut: minOut.toString(),
    priceImpactBps,
    feeAmount: feeTinybars.toString(),
    feeUnit: "tinybar (0.30% SaucerSwap V1 LP fee; network fee excluded)",
    createdAt: new Date(createdAt).toISOString(),
    expiresAt: new Date(createdAt + (options.ttlSeconds ?? SAUCERSWAP_QUOTE_TTL_SECONDS) * 1000).toISOString(),
    routeDigest: sha256Hex(canonicalizeJson(route)),
  };
}
