import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { TradeRequestSchema } from "@/shared/schemas";
import type { SwapQuote, TradeRequest } from "@/shared/types";
import { allowlistedToken, sameAddress, UNISWAP_SEPOLIA } from "./config";

export class UniswapQuoteError extends Error {
  readonly code: "UNSUPPORTED" | "UNAVAILABLE" | "NO_LIQUIDITY" | "INCONSISTENT";
  constructor(code: UniswapQuoteError["code"]) {
    super(`Uniswap quote ${code.toLowerCase().replaceAll("_", " ")}`);
    this.name = "UniswapQuoteError";
    this.code = code;
  }
}

const Amount = z.string().regex(/^(0|[1-9]\d*)$/);
const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);

/** Fields AURA relies on; the provider quote is kept whole because /swap needs it unchanged. */
const ClassicQuoteSchema = z.object({
  chainId: z.literal(UNISWAP_SEPOLIA.chainId),
  swapper: Address,
  tradeType: z.literal("EXACT_INPUT"),
  slippage: z.number().finite(),
  quoteId: z.string().min(1),
  input: z.object({ amount: Amount, token: Address }),
  output: z.object({ amount: Amount, token: Address, recipient: Address, minimumAmount: Amount }),
  gasFee: Amount.optional(),
  priceImpact: z.number().finite().optional(),
  routeString: z.string().optional(),
  blockNumber: Amount.optional(),
}).passthrough();

const QuoteResponseSchema = z.object({
  requestId: z.string().min(1),
  routing: z.string(),
  quote: z.unknown(),
  permitData: z.unknown(),
});

export type UniswapProviderQuote = z.infer<typeof ClassicQuoteSchema>;

export type UniswapQuoteResult = {
  quote: SwapQuote;
  /** Exact provider quote, stored server-side and passed unchanged to /swap. Bound by routeDigest. */
  providerQuote: UniswapProviderQuote;
};

export type UniswapQuoteOptions = {
  apiKey: string;
  fetchFn?: typeof fetch;
  now?: () => number;
  ttlSeconds?: number;
};

/** Digest that binds a normalized quote to the exact provider quote /swap will consume. */
export function uniswapRouteDigest(quote: Pick<SwapQuote, "actor" | "tokenIn" | "tokenOut" | "amountIn" | "expectedOut" | "minOut">,
  providerQuote: UniswapProviderQuote): string {
  return sha256Hex(canonicalizeJson({
    provider: "uniswap-trading-api", network: UNISWAP_SEPOLIA.network, chainId: UNISWAP_SEPOLIA.chainId,
    universalRouter: UNISWAP_SEPOLIA.universalRouter, universalRouterVersion: UNISWAP_SEPOLIA.universalRouterVersion,
    swapper: quote.actor, tokenIn: quote.tokenIn, tokenOut: quote.tokenOut, amountIn: quote.amountIn,
    expectedOut: quote.expectedOut, minOut: quote.minOut, providerQuoteDigest: sha256Hex(canonicalizeJson(providerQuote)),
  }));
}

/**
 * Same-chain CLASSIC quote on Ethereum Sepolia for native ETH -> allowlisted token, for the
 * connected user's own wallet. The response is checked against the request; any mismatch
 * fails closed. A quote is a preview with an expiry, never an execution right.
 */
export async function quoteUniswap(input: TradeRequest, options: UniswapQuoteOptions): Promise<UniswapQuoteResult> {
  const request = TradeRequestSchema.parse(input);
  const config = UNISWAP_SEPOLIA;
  const tokenIn = allowlistedToken(config.allowedTokenIn, request.tokenIn);
  const tokenOut = allowlistedToken(config.allowedTokenOut, request.tokenOut);
  if (request.network !== config.network || request.executionMode !== "USER_SIGNED" || !tokenIn || !tokenOut) {
    throw new UniswapQuoteError("UNSUPPORTED");
  }
  if (!options.apiKey) throw new UniswapQuoteError("UNAVAILABLE");
  const fetchFn = options.fetchFn ?? fetch;
  const now = options.now ?? Date.now;

  let status: number;
  let body: unknown;
  try {
    const response = await fetchFn(`${config.apiBase}/quote`, {
      method: "POST",
      headers: {
        "x-api-key": options.apiKey, "x-universal-router-version": config.universalRouterVersion,
        "Content-Type": "application/json", Accept: "application/json",
      },
      body: JSON.stringify({
        type: "EXACT_INPUT", amount: request.amountIn,
        tokenInChainId: config.chainId, tokenOutChainId: config.chainId, tokenIn, tokenOut,
        swapper: request.userAddress, slippageTolerance: request.slippageBps / 100,
        routingPreference: "BEST_PRICE", protocols: config.protocols,
      }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
    status = response.status;
    body = status === 200 ? await response.json() : undefined;
  } catch {
    throw new UniswapQuoteError("UNAVAILABLE");
  }
  // Provider error bodies are not echoed: they may reflect request details.
  if (status === 404) throw new UniswapQuoteError("NO_LIQUIDITY");
  if (status !== 200) throw new UniswapQuoteError("UNAVAILABLE");

  const envelope = QuoteResponseSchema.safeParse(body);
  if (!envelope.success) throw new UniswapQuoteError("UNAVAILABLE");
  // Native input never needs a Permit2 signature; anything else is not the reviewed flow.
  if (envelope.data.routing !== "CLASSIC" || envelope.data.permitData !== null) throw new UniswapQuoteError("INCONSISTENT");
  const parsed = ClassicQuoteSchema.safeParse(envelope.data.quote);
  if (!parsed.success) throw new UniswapQuoteError("INCONSISTENT");
  const providerQuote = parsed.data;

  const expectedOut = BigInt(providerQuote.output.amount);
  const providerMin = BigInt(providerQuote.output.minimumAmount);
  const ownMin = (expectedOut * BigInt(10_000 - request.slippageBps)) / 10_000n;
  if (!sameAddress(providerQuote.swapper, request.userAddress) || !sameAddress(providerQuote.output.recipient, request.userAddress) ||
      !sameAddress(providerQuote.input.token, tokenIn) || providerQuote.input.amount !== request.amountIn ||
      !sameAddress(providerQuote.output.token, tokenOut) || Math.round(providerQuote.slippage * 100) !== request.slippageBps ||
      providerMin < ownMin || providerMin > expectedOut) {
    throw new UniswapQuoteError("INCONSISTENT");
  }
  if (expectedOut === 0n || providerMin === 0n) throw new UniswapQuoteError("NO_LIQUIDITY");

  const createdAt = now();
  const core = {
    actor: request.userAddress, tokenIn, tokenOut, amountIn: request.amountIn,
    expectedOut: expectedOut.toString(), minOut: providerMin.toString(),
  };
  const symbol = (token: string) => config.tokens[token as keyof typeof config.tokens].symbol;
  return {
    providerQuote,
    quote: {
      quoteId: randomUUID(),
      provenance: "LIVE",
      network: config.network,
      provider: "uniswap-trading-api",
      routeSummary: `${symbol(tokenIn)} -> ${symbol(tokenOut)} via Uniswap Universal Router ${config.universalRouterVersion} ${config.universalRouter}` +
        (providerQuote.routeString ? ` (${providerQuote.routeString.slice(0, 160)})` : ""),
      ...core,
      priceImpactBps: providerQuote.priceImpact === undefined ? null : Math.round(providerQuote.priceImpact * 100),
      feeAmount: providerQuote.gasFee ?? null,
      feeUnit: providerQuote.gasFee ? "wei (estimated network gas; pool fee is already reflected in the output)" : null,
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: new Date(createdAt + (options.ttlSeconds ?? 30) * 1000).toISOString(),
      routeDigest: uniswapRouteDigest(core, providerQuote),
    },
  };
}
