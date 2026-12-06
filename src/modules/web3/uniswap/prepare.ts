import "server-only";
import { z } from "zod";
import { UnsignedTransactionSchema } from "@/shared/schemas";
import type { UnsignedTransaction } from "@/shared/types";
import { UNISWAP_SEPOLIA } from "./config";
import { checkUserIntent, type UserGuardContext } from "./guard";
import type { UniswapProviderQuote } from "./quote";
import { checkUniversalRouterSwap, tightenRouterDeadline } from "./router-actions";

export class UniswapPrepareError extends Error {
  readonly code: "BLOCKED" | "UNAVAILABLE" | "UNSAFE_TRANSACTION";
  readonly violations: string[];
  constructor(code: UniswapPrepareError["code"], violations: string[] = []) {
    super(`Uniswap swap preparation ${code.toLowerCase().replaceAll("_", " ")}`);
    this.name = "UniswapPrepareError";
    this.code = code;
    this.violations = violations;
  }
}

const Quantity = z.string().regex(/^(0x[0-9a-fA-F]+|0|[1-9]\d*)$/).transform(v => BigInt(v));
const SwapResponseSchema = z.object({
  requestId: z.string().min(1),
  swap: z.object({
    to: z.string(), from: z.string(), data: z.string(), value: Quantity, chainId: z.number().int(),
  }).passthrough(),
});

export type PrepareUniswapOptions = { apiKey: string; fetchFn?: typeof fetch };

export type CheckedSwapTerms = {
  actor: string;
  recipient: string;
  tokenOut: string;
  amountIn: string;
  minOut: string;
  /** Unix seconds; the router deadline is shortened to this, never extended. */
  latestDeadline: bigint;
  nowMs: number;
  providerQuote: UniswapProviderQuote;
};

export type CheckedSwap = { calldata: string; value: string; deadline: bigint; route: "V4" | "V3"; amountOutMinimum: bigint };

/**
 * Ask /swap for the provider transaction and accept it only after a full decode against the
 * given terms. This step does not authorize anything: callers must have passed a guard or be
 * an explicitly authorized operator smoke test. It never signs or broadcasts.
 */
export async function buildCheckedUniswapSwap(terms: CheckedSwapTerms, options: PrepareUniswapOptions): Promise<CheckedSwap> {
  if (!options.apiKey) throw new UniswapPrepareError("UNAVAILABLE");
  const fetchFn = options.fetchFn ?? fetch;
  let status: number;
  let body: unknown;
  try {
    const response = await fetchFn(`${UNISWAP_SEPOLIA.apiBase}/swap`, {
      method: "POST",
      headers: {
        "x-api-key": options.apiKey, "x-universal-router-version": UNISWAP_SEPOLIA.universalRouterVersion,
        "Content-Type": "application/json", Accept: "application/json",
      },
      // simulateTransaction makes the provider reject a swap that would revert for this wallet now.
      body: JSON.stringify({ quote: terms.providerQuote, deadline: Number(terms.latestDeadline), simulateTransaction: true, refreshGasPrice: true }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    status = response.status;
    body = status === 200 ? await response.json() : undefined;
  } catch {
    throw new UniswapPrepareError("UNAVAILABLE");
  }
  if (status !== 200) throw new UniswapPrepareError("UNAVAILABLE");
  const parsed = SwapResponseSchema.safeParse(body);
  if (!parsed.success) throw new UniswapPrepareError("UNSAFE_TRANSACTION", ["Provider swap response is malformed."]);
  const tx = parsed.data.swap;
  // The provider applies its own default deadline; shorten it to the approval expiry, never extend.
  const calldata = tightenRouterDeadline(tx.data, terms.latestDeadline);
  const check = checkUniversalRouterSwap({ ...tx, data: calldata, value: tx.value.toString() }, {
    from: terms.actor, recipient: terms.recipient, tokenOut: terms.tokenOut, amountIn: BigInt(terms.amountIn),
    minOut: BigInt(terms.minOut), latestDeadline: terms.latestDeadline, nowSeconds: BigInt(Math.floor(terms.nowMs / 1000)),
  });
  if (!check.ok) throw new UniswapPrepareError("UNSAFE_TRANSACTION", check.violations);
  return { calldata, value: tx.value.toString(), deadline: check.deadline, route: check.route, amountOutMinimum: check.amountOutMinimum };
}

/**
 * Build the single unsigned Universal Router transaction for an approved user-signed intent.
 * The guard runs first; the provider transaction is then decoded and must match the intent
 * exactly. The deadline is shortened to the intent expiry when the provider sets a later one.
 * Nothing is signed or broadcast here; the user reviews and signs the returned transaction.
 */
export async function prepareUniswapSwap(input: unknown, ctx: UserGuardContext, options: PrepareUniswapOptions): Promise<UnsignedTransaction[]> {
  const checked = checkUserIntent(input, ctx);
  if (!checked.allowed) throw new UniswapPrepareError("BLOCKED", checked.violations);
  const { intent, providerQuote } = checked;
  const swap = await buildCheckedUniswapSwap({
    actor: intent.actor, recipient: intent.recipient, tokenOut: intent.tokenOut, amountIn: intent.amountIn, minOut: intent.minOut,
    latestDeadline: BigInt(Math.floor(Date.parse(intent.expiresAt) / 1000)), nowMs: ctx.now, providerQuote,
  }, options);
  return [UnsignedTransactionSchema.parse({
    intentId: intent.intentId, network: intent.network, chainId: UNISWAP_SEPOLIA.chainId, actionType: "SWAP",
    target: UNISWAP_SEPOLIA.universalRouter, calldata: swap.calldata, value: swap.value, from: intent.actor,
    deadline: swap.deadline.toString(),
  })];
}
