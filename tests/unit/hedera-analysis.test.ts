import { afterEach, expect, it, vi } from "vitest";
import { loadHederaAnalysis } from "@/modules/ai/hedera-analysis";
const now = Date.parse("2026-12-06T01:00:00Z"), end = now / 1000;
const request = { chainId: 296 as const, tokenAddress: "0.0.123", tokenSymbol: "TEST" };
const candle = (t: number, price = 1) => ({ tokenId: request.tokenAddress, timestampSeconds: t, closeUsd: price, volumeUsd: 3, liquidityUsd: 100 });
const metadata = { token_id: request.tokenAddress, deleted: false, pause_status: "UNPAUSED", admin_key: null, freeze_key: null, wipe_key: null, supply_key: null };
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it("preserves HTS controls when both independent candle requests fail", async () => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { if (url.includes("mirrornode")) return Response.json(metadata); throw new Error("test-only candle outage"); }));
  const result = await loadHederaAnalysis(request, new AbortController().signal);
  expect(result.hts?.adminKey).toBe(false); expect(result.market).toBeUndefined(); expect(result.liquidity).toBeUndefined();
});
it("preserves market facts when Mirror Node fails and includes actual finer history in the digest", async () => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  let price = 1;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.includes("mirrornode")) throw new Error("test-only metadata outage");
    if (url.includes("latest")) return Response.json(candle(end));
    return Response.json(url.includes("FIVEMIN") ? Array.from({ length: 60 }, (_, i) => candle(end - (60 - i) * 300, price)) : [candle(end - 3600)]);
  }));
  const first = await loadHederaAnalysis(request, new AbortController().signal); price = 2;
  const changed = await loadHederaAnalysis(request, new AbortController().signal);
  expect(first.hts).toBeUndefined(); expect(first.market?.history).toHaveLength(61);
  expect(changed.market?.payloadDigest).not.toBe(first.market?.payloadDigest);
});
it("discards stale market evidence without discarding freshly fetched HTS metadata", async () => {
  vi.useFakeTimers(); vi.setSystemTime(now);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.includes("mirrornode") ? metadata : url.includes("latest") ? candle(end - 86400) : Array.from({ length: 60 }, (_, i) => candle(end - 86400 - (60 - i) * 3600)))));
  const result = await loadHederaAnalysis(request, new AbortController().signal);
  expect(result.market).toBeUndefined(); expect(result.hts).toBeDefined();
});
