import { afterEach, expect, it, vi } from "vitest";
import { collectProposalEvidence } from "@/modules/ai/economics/proposal-evidence";
afterEach(() => vi.restoreAllMocks());
it("records real-response-shaped token/pool evidence without calling reserves a quote or zeroing missing costs", async () => {
  vi.spyOn(globalThis, "fetch").mockImplementation(async url => Response.json(String(url).includes("mirrornode")
    ? { token_id: "0.0.429274", symbol: "USDC", name: "test fixture", decimals: "6", deleted: false }
    : [{ id: 872, contractId: "0.0.11735415", tokenA: { id: "0.0.15058", decimals: 8 }, tokenB: { id: "0.0.429274", decimals: 6 }, tokenReserveA: "7000000000", tokenReserveB: "700000" }]));
  const r = await collectProposalEvidence(new AbortController().signal);
  expect(r.token?.tokenId).toBe("0.0.429274");
  expect(r.pools[0].inputExceedsHbarReserve).toBe(true);
  expect(r.economicAssessment.decision).toBe("FAIL");
  expect(r.economicAssessment.metrics).toBeUndefined();
  expect(r.economicAssessment.checks.find(c => c.id === "service-margin")?.failureKind).toBe("MISSING_EVIDENCE");
});
it("fails closed when the token identity or pool provider fails", async () => {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ symbol: "USDC", token_id: "0.0.999", decimals: "6" }));
  const r = await collectProposalEvidence(new AbortController().signal);
  expect(r.token).toBeNull(); expect(r.economicAssessment.decision).toBe("FAIL"); expect(r.diagnostics.length).toBeGreaterThan(0);
});
