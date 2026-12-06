import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/analysis-preview/route";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { loadLiveObservations } from "@/modules/ai/live-observations";
afterEach(() => vi.restoreAllMocks());
function providers() {
  const end = Math.floor(Date.now() / 1000);
  const candle = { tokenId: "0.0.15058", closeUsd: .05, volumeUsd: 10, liquidityUsd: 1000, timestampSeconds: end };
  return vi.spyOn(globalThis, "fetch").mockImplementation(async url => {
    const path = String(url);
    if (path.includes("/prices/latest/")) return Response.json(candle);
    if (path.includes("/prices/")) return Response.json(Array.from({ length: 72 }, (_, i) => ({ ...candle, closeUsd: .05 + i / 100000, timestampSeconds: end - (72 - i) * 3600 })));
    return Response.json({ token_id: "0.0.15058", symbol: "WHBAR", decimals: "8", total_supply: "100000000", type: "FUNGIBLE_COMMON", deleted: false, pause_status: "NOT_APPLICABLE", admin_key: null, freeze_key: null, wipe_key: null, supply_key: { key: "test-only" } });
  });
}
it("runs real specialists on validated Testnet candles and controls, without auth or synthetic financial inputs", async () => {
  providers();
  const response = await GET();
  const result = await response.json();
  expect(result.providerFacts.status).toBe("RECEIVED");
  expect(result.completedStages).toContain("human_review");
  expect(result.marketReport.status).toBe("AVAILABLE");
  expect(result.securityReport?.status).toBe("AVAILABLE");
  expect(result.liquidityReport.status).toBe("AVAILABLE");
  // Simulation and decision run on the same live evidence; the open HTS challenge keeps the result at review.
  expect(result.simulationReport.status).toBeDefined();
  expect(result.decisionReport.recommendation).not.toBe("APPROVE");
  expect(result.policy.analysisRecommendation).not.toBe("LOW_RISK");
  expect(result.chartHistory.length).toBeGreaterThan(50);
  expect(result.instrument.tokenId).toBe("0.0.15058");
  expect(result.completedStages).toContain("simulation");
  expect(result.policy.executionEligible).toBe(false);
});
it("validates observations against time after fetching, rather than rejecting fresh evidence as future", async () => {
  providers();
  const result = await runInvestigation("WHBAR", "0.0.15058", 296, { loadObservations: loadLiveObservations });
  expect(result.errors).not.toContain("Observation adapter unavailable or returned invalid evidence");
  expect(result.completedStages).toContain("human_review");
  expect(result.securityReport?.status).toBe("AVAILABLE");
});

it("does not label gapped hourly observations as a complete 24-hour volume measurement", async () => {
  const mock = providers();
  const original = mock.getMockImplementation()!;
  mock.mockImplementation(async (...args) => {
    const response = await original(...args);
    if (String(args[0]).includes("/prices/") && !String(args[0]).includes("/latest/")) {
      const rows = await response.json();
      return Response.json(rows.filter((_: unknown, index: number) => index !== 68));
    }
    return response;
  });
  const result = await runInvestigation("WHBAR", "0.0.15058", 296, { loadObservations: loadLiveObservations });
  expect(result.marketReport?.status).toBe("AVAILABLE");
  expect(result.volume24h).toBeUndefined();
  expect(result.liquidityReport?.status).toBe("UNAVAILABLE");
});

it("requests finer genuine candles for newly listed tokens instead of padding history or dropping controls", async () => {
  const mock = providers(), original = mock.getMockImplementation()!;
  mock.mockImplementation(async (...args) => {
    const response = await original(...args);
    if (String(args[0]).includes("interval=HOUR")) return Response.json((await response.json()).slice(-30));
    return response;
  });
  const result = await runInvestigation("WHBAR", "0.0.15058", 296, { loadObservations: loadLiveObservations });
  expect(mock.mock.calls.some(args => String(args[0]).includes("/prices/") && String(args[0]).includes("&interval=FIVEMIN"))).toBe(true);
  expect(result.marketReport?.status).toBe("AVAILABLE");
  expect(result.securityReport?.status).toBe("AVAILABLE");
  expect(result.errors).not.toContain("Observation adapter unavailable or returned invalid evidence");
  expect(result.completedStages).toContain("human_review");
});
