import { expect, it } from "vitest";
import { createVolatilityBaselinePredictor, VOLATILITY_BASELINE } from "@/modules/ai/models/volatility-baseline";

const NOW = Date.parse("2026-12-06T10:00:00Z");
const signal = new AbortController().signal;
/** Test-only observation: alternating ±1% log moves every 5 minutes, so variance per second is 0.0001 / 300. */
function observation(points = 60, move = 0.01) {
  const history = Array.from({ length: points }, (_, i) => ({ timestamp: NOW - (points - i) * 300_000, price: 2 * Math.exp(i % 2 ? move : 0) }));
  return { chainId: 296 as const, tokenAddress: "0.0.123", source: "test-only candles", observedAt: new Date(NOW).toISOString(), blockRef: "test", payloadDigest: "d".repeat(64), priceUsd: 2, history };
}

it("returns the driftless log-normal in-band probability with a window that opens after HCS consensus", async () => {
  const prediction = await createVolatilityBaselinePredictor({ horizonSeconds: 1800, now: () => NOW }).predict(observation(), signal);
  const spread = 0.01 * Math.sqrt((VOLATILITY_BASELINE.startDelaySeconds + 1800) / 300);
  // Φ(ln1.02/s) − Φ(ln0.98/s) ≈ 0.564 for s ≈ 0.0257.
  expect(spread).toBeCloseTo(0.0257, 3);
  expect(prediction.probabilityBps).toBeGreaterThan(5550);
  expect(prediction.probabilityBps).toBeLessThan(5720);
  expect(prediction).toMatchObject({ modelId: "aura-volatility-baseline", modelVersion: "1.0.0", target: "price-in-range", baselinePriceUsd: 2, source: "test-only candles", sourcePayloadDigest: "d".repeat(64) });
  expect(prediction.lowerPriceUsd).toBeCloseTo(1.96, 10);
  expect(prediction.upperPriceUsd).toBeCloseTo(2.04, 10);
  expect(Date.parse(prediction.observationStart) - NOW).toBe(180_000);
  expect(Date.parse(prediction.observationEnd) - Date.parse(prediction.observationStart)).toBe(1_800_000);
});

it("is deterministic, binds its parameters by hash, and is less confident over longer windows", async () => {
  const short = createVolatilityBaselinePredictor({ horizonSeconds: 600, now: () => NOW });
  const long = createVolatilityBaselinePredictor({ horizonSeconds: 7200, now: () => NOW });
  const a = await short.predict(observation(), signal), b = await short.predict(observation(), signal), c = await long.predict(observation(), signal);
  expect(a).toEqual(b);
  expect(a.artifactSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(c.artifactSha256).not.toBe(a.artifactSha256);
  expect(c.probabilityBps).toBeLessThan(a.probabilityBps);
});

it("refuses to forecast from too little or flat history and clamps extreme probabilities", async () => {
  const predictor = createVolatilityBaselinePredictor({ horizonSeconds: 600, now: () => NOW });
  await expect(predictor.predict({ ...observation(), history: observation().history.slice(0, 50).map(point => ({ ...point, timestamp: NOW })) }, signal)).rejects.toThrow("Not enough");
  await expect(predictor.predict(observation(60, 0), signal)).rejects.toThrow("no measurable volatility");
  expect((await predictor.predict(observation(60, 0.0000001), signal)).probabilityBps).toBe(VOLATILITY_BASELINE.maxProbabilityBps);
  expect((await predictor.predict(observation(60, 3), signal)).probabilityBps).toBe(VOLATILITY_BASELINE.minProbabilityBps);
  expect(() => createVolatilityBaselinePredictor({ horizonSeconds: 30 })).toThrow("Invalid forecast horizon");
});
