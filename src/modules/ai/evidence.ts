import { z } from "zod";
import { SwapQuoteSchema } from "@/shared/schemas";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";

const finitePositive = z.number().finite().positive();
const nonnegative = z.number().finite().nonnegative();
export const AnalysisRequestSchema = z.object({
  tokenSymbol: z.string().trim().min(1).max(32),
  tokenAddress: z.string().min(1).max(80),
  chainId: z.union([z.literal(296), z.literal(11155111)]),
}).strict().superRefine((v, ctx) => {
  const valid = v.chainId === 11155111 ? /^0x[a-fA-F0-9]{40}$/.test(v.tokenAddress)
    : /^(HBAR|0\.0\.[1-9]\d*|0x[a-fA-F0-9]{40})$/.test(v.tokenAddress);
  if (!valid) ctx.addIssue({ code: "custom", path: ["tokenAddress"], message: "Token identifier does not match testnet" });
});
export type AnalysisRequest = z.infer<typeof AnalysisRequestSchema>;

const OriginSchema = z.object({
  chainId: z.union([z.literal(296), z.literal(11155111)]),
  tokenAddress: z.string().min(1),
  source: z.string().min(1).max(200),
  observedAt: z.string().datetime({ offset: true }),
  blockRef: z.string().min(1).max(200),
  payloadDigest: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export const MarketObservationSchema = OriginSchema.extend({
  priceUsd: finitePositive,
  history: z.array(z.object({ timestamp: z.number().int().nonnegative(), price: finitePositive }).strict()).min(50).max(10000),
  volume24hUsd: nonnegative.optional(),
}).strict();
export const SecurityObservationSchema = OriginSchema.extend({
  verified: z.boolean(),
  sourceCode: z.string().min(1).optional(),
  compiler: z.string().min(1).optional(),
  contractAgeDays: nonnegative.optional(),
  transactionCount: z.number().int().nonnegative().optional(),
  // Explicit provider observations, never inferred from explorer availability.
  warnings: z.array(z.string().max(500)).max(100),
}).strict();
export const LiquidityObservationSchema = OriginSchema.extend({
  tvlUsd: nonnegative,
  volume24hUsd: nonnegative,
  tvl7daysAgoUsd: finitePositive.optional(),
  volumeHistoryUsd: z.array(nonnegative).length(7).optional(),
  // A current provider quote is required for actual price-impact analysis.
  quotePriceImpactBps: z.number().int().min(0).max(10000).optional(),
}).strict();
const usdMicros = z.string().regex(/^(0|[1-9]\d{0,29})$/);
export const StressObservationSchema = OriginSchema.extend({
  // All valuations share USD and the source timestamp. Quote output is BEFORE
  // the explicitly itemized costs; adapters must not double-count quote fees.
  amountInRaw: z.string().regex(/^[1-9]\d{0,77}$/),
  tokenIn: z.string().min(1), tokenOut: z.string().min(1),
  principalUsdMicros: usdMicros.refine(value => BigInt(value) > 0n),
  grossOutputUsdMicros: usdMicros,
  gasUsdMicros: usdMicros,
  protocolFeeUsdMicros: usdMicros,
  serviceFeeUsdMicros: usdMicros,
  transferFeeUsdMicros: usdMicros,
  exitFeeUsdMicros: usdMicros,
  quoteExpiresAt: z.string().datetime({ offset: true }),
  maxLossBps: z.number().int().min(0).max(10000),
  maxPoolShareBps: z.number().int().min(1).max(10000),
}).strict();
export const ObservationSetSchema = z.object({
  quote: OriginSchema.extend({ quote: SwapQuoteSchema }).strict().optional(),
  hts: OriginSchema.extend({ deleted: z.boolean(), paused: z.boolean(), adminKey: z.boolean(), freezeKey: z.boolean(), wipeKey: z.boolean(), supplyKey: z.boolean() }).strict().optional(),
  market: MarketObservationSchema.optional(),
  security: SecurityObservationSchema.optional(),
  liquidity: LiquidityObservationSchema.optional(),
  stress: StressObservationSchema.optional(),
}).strict();
export type ObservationSet = z.infer<typeof ObservationSetSchema>;
export type ObservationOrigin = z.infer<typeof OriginSchema>;
export const EVIDENCE_MAX_AGE_MS = 300_000;

/** Provider metadata is an attribution requirement, not proof of identity or live provenance.
 * Only trusted server adapters may supply observations; HTTP clients cannot submit these. */
export function validateOrigin(origin: ObservationOrigin, request: AnalysisRequest, now: number): void {
  if (origin.chainId !== request.chainId || origin.tokenAddress.toLowerCase() !== request.tokenAddress.toLowerCase()) {
    throw new Error("Evidence network/token mismatch");
  }
  const age = now - Date.parse(origin.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > EVIDENCE_MAX_AGE_MS) throw new Error("Evidence stale or future-dated");
}

export function validateObservations(raw: unknown, input: { tokenSymbol: string; tokenAddress: string; chainId: number }, now: number): ObservationSet {
  const request = AnalysisRequestSchema.parse({ tokenSymbol: input.tokenSymbol, tokenAddress: input.tokenAddress, chainId: input.chainId });
  const observations = ObservationSetSchema.parse(raw);
  for (const observation of Object.values(observations)) {
    if (observation) validateOrigin(observation, request, now);
  }
  if (observations.quote) {
    const source = observations.quote, quote = source.quote;
    if (quote.provenance !== "LIVE" || quote.network !== (request.chainId === 296 ? "hedera-testnet" : "ethereum-sepolia") ||
        quote.tokenOut.toLowerCase() !== request.tokenAddress.toLowerCase() || quote.createdAt !== source.observedAt ||
        Date.parse(quote.expiresAt) <= now || BigInt(quote.minOut) > BigInt(quote.expectedOut) ||
        source.payloadDigest !== sha256Hex(canonicalizeJson(quote))) throw new Error("Quote origin, expiry or digest mismatch");
  }
  const stress = observations.stress;
  if (stress && (stress.tokenOut.toLowerCase() !== request.tokenAddress.toLowerCase() || stress.tokenIn.toLowerCase() === stress.tokenOut.toLowerCase() || Date.parse(stress.quoteExpiresAt) <= now)) {
    throw new Error("Stress quote token or expiry mismatch");
  }
  const market = observations.market;
  if (market) {
    for (let i = 0; i < market.history.length; i++) {
      const sample = market.history[i];
      if (sample.timestamp > Date.parse(market.observedAt) ||
        (i > 0 && sample.timestamp <= market.history[i - 1].timestamp)) {
        throw new Error("Market history must be ordered, unique and observed before its source timestamp");
      }
    }
    if (Date.parse(market.observedAt) - market.history.at(-1)!.timestamp > EVIDENCE_MAX_AGE_MS) {
      throw new Error("Latest historical price is stale");
    }
  }
  return observations;
}
