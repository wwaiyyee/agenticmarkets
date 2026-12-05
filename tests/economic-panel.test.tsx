import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { EconomicPanel, ProposalResultSchema } from "@/components/EconomicPanel";
afterEach(cleanup);
it("shows the fixed requested proposal, actual-response-shaped reserves and failure reasons without inventing profit", () => {
  const proposal = ProposalResultSchema.parse({ comparisonId: "test-run", checkedAt: "2026-12-06T00:00:00Z", scope: "Reported reserves, not a quote", diagnostics: [], sourceLinks: [],
    token: { tokenId: "0.0.429274", name: "USD Coin", symbol: "USDC", decimals: 6 },
    pools: [{ contractId: "0.0.11735415", hbarReserveTinybar: "7000000000", usdcReserveRaw: "757041", inputExceedsHbarReserve: true }],
    economicAssessment: { decision: "FAIL", executionEligible: false, proposal: { amountInTinybar: "100000000000", serviceFeeTinybar: "500000000", tokenOut: "0.0.429274" },
      checks: [{ id: "service-margin", status: "FAIL", failureKind: "MISSING_EVIDENCE", reason: "Operating costs are unmeasured" }] } });
  render(<EconomicPanel proposal={proposal} />);
  expect(screen.getByRole("heading", { name: "Economic decision: FAIL" })).toBeTruthy();
  expect(screen.getByText("AI tariff 5 HBAR · not charged")).toBeTruthy();
  expect(screen.getByText("70 HBAR / 0.757041 USDC")).toBeTruthy();
  expect(screen.getByText("Operating costs are unmeasured")).toBeTruthy();
  expect(screen.getByText("No executable quote recorded")).toBeTruthy();
});
