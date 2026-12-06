import "server-only";
import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { DecimalStringSchema } from "@/shared/schemas";
import type { PriceObservation, PriceObserver } from "./outcome-observation";

/** Must equal the market observation source in hedera-analysis.ts, so the forecast and its outcome use one source. */
export const SAUCERSWAP_CANDLE_SOURCE = "SaucerSwap Testnet candles";
const CANDLE_SECONDS = 300;
/** A close older than this before the window end cannot stand in for the end-of-window price. */
const MAX_CLOSE_AGE_SECONDS = 900;

const Candle = z.object({ tokenId: z.string(), closeUsd: z.coerce.number().finite().positive(), timestampSeconds: z.number().int() });

function decimal(value: number): string {
  const text = /e/i.test(String(value)) ? value.toFixed(20).replace(/\.?0+$/, "") : String(value);
  return DecimalStringSchema.parse(text);
}

/**
 * Outcome price for a committed Hedera forecast: the close of the latest whole five-minute SaucerSwap
 * Testnet candle that ends at or before the window end (CLOSE_AT_OR_BEFORE_END, tolerance 0). Treating
 * the candle timestamp as its open time means the chosen close is never after the deadline. Returns
 * null for any other source, network or pair, a missing or stale candle, or a provider failure.
 */
export function createSaucerSwapPriceObserver(options: { fetch?: typeof fetch; apiKey?: string; baseUrl?: string } = {}): PriceObserver {
  const get = options.fetch ?? fetch;
  const base = options.baseUrl ?? "https://test-api.saucerswap.finance";
  return async (prediction): Promise<PriceObservation | null> => {
    const token = /^(0\.0\.[1-9]\d*)\/USD$/.exec(prediction.pair)?.[1];
    if (prediction.source !== SAUCERSWAP_CANDLE_SOURCE || prediction.network !== "hedera-testnet" || !token || prediction.samplingRule !== "CLOSE_AT_OR_BEFORE_END") return null;
    const endMs = Date.parse(prediction.observationEnd);
    if (!Number.isFinite(endMs)) return null;
    const endSeconds = Math.floor(endMs / 1000);
    const path = `tokens/prices/${token}?from=${endSeconds - 3600}&to=${endSeconds}&interval=FIVEMIN`;
    try {
      const response = await get(`${base}/${path}`, { cache: "no-store", headers: options.apiKey ? { "x-api-key": options.apiKey } : {} });
      if (!response.ok) return null;
      const candles = z.array(z.unknown()).parse(await response.json()).flatMap(raw => {
        const parsed = Candle.safeParse(raw);
        return parsed.success && parsed.data.tokenId === token ? [parsed.data] : [];
      });
      const closed = candles.filter(candle => candle.timestampSeconds + CANDLE_SECONDS <= endSeconds)
        .sort((a, b) => b.timestampSeconds - a.timestampSeconds)[0];
      if (!closed || endSeconds - (closed.timestampSeconds + CANDLE_SECONDS) > MAX_CLOSE_AGE_SECONDS) return null;
      const observedAt = new Date(endMs).toISOString();
      return {
        priceUsd: decimal(closed.closeUsd), observedAt, source: prediction.source, network: prediction.network, pair: prediction.pair,
        samplingRule: prediction.samplingRule,
        evidence: { sourceId: prediction.source, observedAt, reference: `${path}#${closed.timestampSeconds}`, evidenceType: "OUTCOME_OBSERVATION", status: "VERIFIED",
          payloadDigest: sha256Hex(canonicalizeJson({ path, candle: closed })) },
      };
    } catch { return null; }
  };
}
