import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/analysis-preview/route";
afterEach(() => vi.restoreAllMocks());
it("runs native inspection without auth or DB and keeps network rates separate from market prices", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ current_rate: { cent_equivalent: 1, hbar_equivalent: 1, expiration_time: 1796500800 }, timestamp: "1796497262.859453424" }));
  const response = await GET();
  const result = await response.json();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(result.providerFacts.status).toBe("RECEIVED");
  expect(result.completedStages).toHaveLength(7);
  expect(result.currentPrice).toBeUndefined();
  expect(result.stressResults.total).toBe(100);
  expect(result.policy.executionEligible).toBe(false);
});
