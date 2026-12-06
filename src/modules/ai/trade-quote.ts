import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { SwapQuoteSchema, TradeRequestSchema } from "@/shared/schemas";
import type { TradeRequest } from "@/shared/types";
import { validateObservations, type ObservationSet } from "./evidence";

/** Trusted Web3 result only. HTTP clients never supply quotes or observed costs. */
export function bindTradeQuote(raw: unknown, input: TradeRequest, actor: string, now = Date.now()): NonNullable<ObservationSet["quote"]> {
  const request = TradeRequestSchema.parse(input), quote = SwapQuoteSchema.parse(raw);
  if (quote.network !== request.network || quote.actor.toLowerCase() !== actor.toLowerCase() ||
      quote.tokenIn.toLowerCase() !== request.tokenIn.toLowerCase() || quote.tokenOut.toLowerCase() !== request.tokenOut.toLowerCase() ||
      quote.amountIn !== request.amountIn ||
      BigInt(quote.minOut) < BigInt(quote.expectedOut) * BigInt(10000 - request.slippageBps) / 10000n) throw new Error("Web3 quote does not match the server trade request");
  const source = { chainId: request.network === "hedera-testnet" ? 296 as const : 11155111 as const, tokenAddress: request.tokenOut,
    source: quote.provider, observedAt: quote.createdAt, blockRef: `quote:${quote.quoteId}`, payloadDigest: sha256Hex(canonicalizeJson(quote)), quote };
  return validateObservations({ quote: source }, { chainId: source.chainId, tokenSymbol: "quote", tokenAddress: request.tokenOut }, now).quote!;
}
