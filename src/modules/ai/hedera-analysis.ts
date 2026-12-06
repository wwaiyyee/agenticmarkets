import "server-only";
import { z } from "zod";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { validateObservations, type AnalysisRequest, type ObservationSet } from "./evidence";
import { SAUCERSWAP_CANDLE_SOURCE } from "./reputation/saucerswap-price-observer";

const number = z.coerce.number().finite().nonnegative();
const Candle = z.object({ tokenId: z.string(), closeUsd: number, volumeUsd: number, liquidityUsd: number, timestampSeconds: z.number().int() });
async function get(path: string, signal: AbortSignal) {
  const response = await fetch(`https://test-api.saucerswap.finance/${path}`, { signal, cache: "no-store", headers: process.env.SAUCERSWAP_API_KEY ? { "x-api-key": process.env.SAUCERSWAP_API_KEY } : {} });
  if (!response.ok) throw new Error(`SaucerSwap Testnet HTTP ${response.status}`);
  return response.json() as Promise<unknown>;
}
/** Read-only analytics for an explicit HTS token, never a signing/route allowlist. */
export async function loadHederaAnalysis(request: AnalysisRequest, signal: AbortSignal) {
  if (request.chainId !== 296 || !/^0\.0\.[1-9]\d*$/.test(request.tokenAddress)) return {};
  const end = Math.floor(Date.now() / 1000);
  const id = request.tokenAddress;
  const [rawResult, latestResult, metadataResult] = await Promise.allSettled([
    get(`tokens/prices/${id}?from=${end - 3 * 86400}&to=${end}&interval=HOUR`, signal),
    get(`tokens/prices/latest/${id}?interval=FIVEMIN`, signal),
    fetch(`https://testnet.mirrornode.hedera.com/api/v1/tokens/${id}`, { signal, cache: "no-store" }),
  ]);
  const parsedCandles = z.array(Candle).safeParse(rawResult.status === "fulfilled" ? rawResult.value : undefined);
  const parsedLatest = Candle.safeParse(latestResult.status === "fulfilled" ? latestResult.value : undefined);
  const latest = parsedLatest.success && parsedLatest.data.tokenId === id && parsedLatest.data.closeUsd > 0 ? parsedLatest.data : undefined;
  const candles = (parsedCandles.success ? parsedCandles.data : []).filter(c => c.tokenId === id && c.closeUsd > 0).sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  const unique = new Map(candles.map(c => [c.timestampSeconds, c])); if (latest) unique.set(latest.timestampSeconds, latest);
  let history = [...unique.values()].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
  // Newly listed assets may lack 50 hourly observations. Request real finer
  // observations rather than padding/interpolating prices or discarding HTS facts.
  if (latest && history.length < 50) {
    try {
      const finer = z.array(Candle).parse(await get(`tokens/prices/${id}?from=${end - 3 * 86400}&to=${end}&interval=FIVEMIN`, signal));
      const points = new Map(finer.filter(c => c.tokenId === id && c.closeUsd > 0).map(c => [c.timestampSeconds, c]));
      points.set(latest.timestampSeconds, latest);
      history = [...points.values()].sort((a, b) => a.timestampSeconds - b.timestampSeconds);
    } catch { /* Keep genuine hourly observations; no synthetic history. */ }
  }
  // Last 24 closed hourly candles; never annualized or synthesized from price.
  const hourly = candles.filter(c => c.timestampSeconds <= end).slice(-24);
  const fullDay = hourly.length === 24 && hourly.every((c, i) => i === 0 || c.timestampSeconds - hourly[i - 1].timestampSeconds === 3600);
  const volume = hourly.reduce((sum, c) => sum + c.volumeUsd, 0);
  const source = latest ? { chainId: 296 as const, tokenAddress: id, source: SAUCERSWAP_CANDLE_SOURCE, observedAt: new Date(latest.timestampSeconds * 1000).toISOString(),
    blockRef: `provider-candle:${latest.timestampSeconds}`, payloadDigest: sha256Hex(canonicalizeJson({ candles, latest, history })) } : undefined;
  const observations: Record<string, unknown> = {
    ...(latest && source && history.length >= 50 ? { market: { ...source, priceUsd: latest.closeUsd, history: history.map(c => ({ timestamp: c.timestampSeconds * 1000, price: c.closeUsd })), ...(fullDay ? { volume24hUsd: volume } : {}) } } : {}),
  };
  if (latest && source && fullDay) observations.liquidity = { ...source, tvlUsd: latest.liquidityUsd, volume24hUsd: volume,
    ...(candles[0]?.liquidityUsd > 0 ? { tvl7daysAgoUsd: candles[0].liquidityUsd } : {}),
    ...(hourly.length >= 7 ? { volumeHistoryUsd: hourly.slice(-7).map(c => c.volumeUsd) } : {}) };
  const metadataResponse = metadataResult.status === "fulfilled" ? metadataResult.value : undefined;
  try {
    if (!metadataResponse?.ok) throw new Error("HTS controls unavailable");
    const metadata = z.object({ token_id: z.literal(id), deleted: z.boolean(), pause_status: z.string(), admin_key: z.unknown(), freeze_key: z.unknown(), wipe_key: z.unknown(), supply_key: z.unknown() }).parse(await metadataResponse.json());
    for (const key of ["admin_key", "freeze_key", "wipe_key", "supply_key"] as const) if (metadata[key] === undefined) throw new Error("Missing HTS control field");
    observations.hts = { chainId: 296, tokenAddress: id, source: "Hedera Testnet Mirror Node token controls", observedAt: new Date().toISOString(), blockRef: `mirror-token:${id}`, payloadDigest: sha256Hex(canonicalizeJson(metadata)),
      deleted: metadata.deleted, paused: metadata.pause_status === "PAUSED", adminKey: metadata.admin_key !== null, freezeKey: metadata.freeze_key !== null, wipeKey: metadata.wipe_key !== null, supplyKey: metadata.supply_key !== null };
  } catch { /* Independent HTS failure cannot erase valid candle evidence. */ }
  const validated: ObservationSet = {};
  for (const [key, value] of Object.entries(observations)) {
    try { Object.assign(validated, validateObservations({ [key]: value }, request, Date.now())); }
    catch { /* Discard only the invalid/stale source, never substitute values. */ }
  }
  return validated;
}
