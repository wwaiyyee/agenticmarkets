import { expect, it, vi } from "vitest";
import { createSaucerSwapPriceObserver, SAUCERSWAP_CANDLE_SOURCE } from "@/modules/ai/reputation/saucerswap-price-observer";
import { observeOutcome } from "@/modules/ai/reputation/outcome-observation";
import { fixtureAgentIdentity, fixturePrediction } from "../fixtures/contracts";

const END = Date.parse("2026-12-06T10:30:00.000Z"), endSeconds = END / 1000;
const prediction = { ...fixturePrediction, provenance: "LIVE" as const, agent: { ...fixtureAgentIdentity, provenance: "LIVE" as const },
  network: "hedera-testnet" as const, pair: "0.0.123/USD", source: SAUCERSWAP_CANDLE_SOURCE,
  baselinePrice: "2", lowerBound: "1.96", upperBound: "2.04",
  commitDeadline: "2026-12-06T10:00:00.000Z", observationStart: "2026-12-06T10:00:00.000Z", observationEnd: new Date(END).toISOString() };
const candle = (openSeconds: number, closeUsd: number, tokenId = "0.0.123") => ({ tokenId, closeUsd, volumeUsd: 1, liquidityUsd: 1, timestampSeconds: openSeconds });
const provider = (rows: unknown, ok = true) => vi.fn(async () => new Response(JSON.stringify(rows), { status: ok ? 200 : 503 }));

it("uses the close of the last whole candle ending at or before the deadline, and passes the strict outcome checks", async () => {
  const fetch = provider([candle(endSeconds - 600, 1.9), candle(endSeconds - 300, 2.01), candle(endSeconds - 120, 3), candle(endSeconds - 300, 9, "0.0.999")]);
  const observer = createSaucerSwapPriceObserver({ fetch, apiKey: "test-only" });
  const observation = await observer(prediction);
  expect(observation).toMatchObject({ priceUsd: "2.01", observedAt: new Date(END).toISOString(), source: SAUCERSWAP_CANDLE_SOURCE, pair: "0.0.123/USD",
    evidence: { status: "VERIFIED", sourceId: SAUCERSWAP_CANDLE_SOURCE, reference: expect.stringContaining(`#${endSeconds - 300}`) } });
  const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe(`https://test-api.saucerswap.finance/tokens/prices/0.0.123?from=${endSeconds - 3600}&to=${endSeconds}&interval=FIVEMIN`);
  expect(init.headers).toEqual({ "x-api-key": "test-only" });
  const outcome = await observeOutcome(prediction, observer, () => END + 60_000);
  expect(outcome).toMatchObject({ status: "VALID", binaryOutcome: 1, observedPrice: "2.01" });
  const outside = await observeOutcome(prediction, createSaucerSwapPriceObserver({ fetch: provider([candle(endSeconds - 300, 2.05)]) }), () => END + 60_000);
  expect(outside).toMatchObject({ status: "VALID", binaryOutcome: 0 });
});

it("returns nothing for other sources, networks or pairs, stale or missing candles, and provider failures", async () => {
  const fetch = provider([candle(endSeconds - 300, 2)]);
  const observer = createSaucerSwapPriceObserver({ fetch });
  expect(await observer({ ...prediction, source: "other" })).toBeNull();
  expect(await observer({ ...prediction, network: "ethereum-sepolia" })).toBeNull();
  expect(await observer({ ...prediction, pair: "WETH/USDC" })).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(await createSaucerSwapPriceObserver({ fetch: provider([candle(endSeconds - 1500, 2)]) })(prediction)).toBeNull();
  expect(await createSaucerSwapPriceObserver({ fetch: provider([candle(endSeconds - 60, 2)]) })(prediction)).toBeNull();
  expect(await createSaucerSwapPriceObserver({ fetch: provider([], false) })(prediction)).toBeNull();
  expect(await createSaucerSwapPriceObserver({ fetch: vi.fn(async () => { throw new Error("down"); }) })(prediction)).toBeNull();
  const unavailable = await observeOutcome(prediction, createSaucerSwapPriceObserver({ fetch: provider([]) }), () => END + 60_000);
  expect(unavailable).toMatchObject({ status: "UNAVAILABLE", binaryOutcome: null });
});
