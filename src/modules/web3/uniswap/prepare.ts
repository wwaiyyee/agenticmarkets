import "server-only";
import { z } from "zod";
import { UnsignedTransactionSchema } from "@/shared/schemas";
import type { UnsignedTransaction } from "@/shared/types";
import { UNISWAP_SEPOLIA } from "./config";
import { checkUserIntent, type UserGuardContext } from "./guard";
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
  if (!options.apiKey) throw new UniswapPrepareError("UNAVAILABLE");
  const fetchFn = options.fetchFn ?? fetch;
  const deadline = BigInt(Math.floor(Date.parse(intent.expiresAt) / 1000));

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
      body: JSON.stringify({ quote: providerQuote, deadline: Number(deadline), simulateTransaction: true, refreshGasPrice: true }),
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
  // The provider applies its own default deadline; shorten it to the intent expiry, never extend.
  const calldata = tightenRouterDeadline(tx.data, deadline);

  const check = checkUniversalRouterSwap({ ...tx, data: calldata, value: tx.value.toString() }, {
    from: intent.actor, recipient: intent.recipient, tokenOut: intent.tokenOut, amountIn: BigInt(intent.amountIn),
    minOut: BigInt(intent.minOut), latestDeadline: deadline, nowSeconds: BigInt(Math.floor(ctx.now / 1000)),
  });
  if (!check.ok) throw new UniswapPrepareError("UNSAFE_TRANSACTION", check.violations);

  return [UnsignedTransactionSchema.parse({
    intentId: intent.intentId, network: intent.network, chainId: UNISWAP_SEPOLIA.chainId, actionType: "SWAP",
    target: UNISWAP_SEPOLIA.universalRouter, calldata, value: tx.value.toString(), from: intent.actor,
    deadline: check.deadline.toString(),
  })];
}
