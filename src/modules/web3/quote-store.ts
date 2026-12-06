import "server-only";
import { MongoServerError, type Collection } from "mongodb";
import { SwapQuoteSchema } from "@/shared/schemas";
import type { SwapQuote } from "@/shared/types";
import { uniswapRouteDigest, type UniswapProviderQuote } from "./uniswap/quote";

export type StoredQuoteRecord = {
  quoteId: string;
  network: SwapQuote["network"];
  provider: string;
  quote: SwapQuote;
  /** Exact Uniswap provider quote that /swap must receive unchanged; absent for SaucerSwap. */
  providerQuote?: UniswapProviderQuote;
  createdAt: Date;
  expiresAt: Date;
};

export type StoredQuote = { quote: SwapQuote; providerQuote: UniswapProviderQuote | null };

export class QuoteStoreError extends Error {
  readonly code: "CONFLICT" | "INVALID";
  constructor(code: QuoteStoreError["code"]) {
    super(`Stored quote ${code.toLowerCase()}`);
    this.name = "QuoteStoreError";
    this.code = code;
  }
}

function validate(quote: SwapQuote, providerQuote: UniswapProviderQuote | null | undefined): StoredQuote {
  const parsed = SwapQuoteSchema.parse(quote);
  if (parsed.provenance !== "LIVE") throw new QuoteStoreError("INVALID");
  if (parsed.provider === "uniswap-trading-api") {
    if (!providerQuote || uniswapRouteDigest(parsed, providerQuote) !== parsed.routeDigest) throw new QuoteStoreError("INVALID");
    return { quote: parsed, providerQuote };
  }
  if (providerQuote) throw new QuoteStoreError("INVALID");
  return { quote: parsed, providerQuote: null };
}

/**
 * Immutable server-side quotes, keyed by quoteId (unique index `uniq_quote_id`). Guards load
 * quotes from here by an intent's quoteId; a client never supplies quote terms.
 */
export function createMongoQuoteStore(collection: Collection<StoredQuoteRecord>, clock: () => Date = () => new Date()) {
  async function save(quote: SwapQuote, providerQuote?: UniswapProviderQuote): Promise<void> {
    const valid = validate(quote, providerQuote);
    const record: StoredQuoteRecord = {
      quoteId: valid.quote.quoteId, network: valid.quote.network, provider: valid.quote.provider, quote: valid.quote,
      ...(valid.providerQuote ? { providerQuote: valid.providerQuote } : {}),
      createdAt: clock(), expiresAt: new Date(valid.quote.expiresAt),
    };
    try {
      const result = await collection.insertOne({ ...record }, { writeConcern: { w: "majority", j: true } });
      if (!result.acknowledged) throw new Error("Quote write was not acknowledged");
    } catch (error) {
      // quoteIds are random UUIDs, so a duplicate means a replay or a bug: never overwrite.
      if (error instanceof MongoServerError && error.code === 11000) throw new QuoteStoreError("CONFLICT");
      throw error;
    }
  }

  async function load(quoteId: string): Promise<StoredQuote | null> {
    const row = await collection.findOne({ quoteId }, { readPreference: "primary", readConcern: { level: "majority" } });
    if (!row) return null;
    if (row.quote?.quoteId !== quoteId || row.network !== row.quote.network || row.provider !== row.quote.provider) {
      throw new QuoteStoreError("INVALID");
    }
    return validate(row.quote, row.providerQuote);
  }

  return { save, load };
}

export type QuoteStore = ReturnType<typeof createMongoQuoteStore>;
