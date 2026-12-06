import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LiquidityIdentityProof, LiquidityIdentitySchema } from "@/components/LiquidityIdentityProof";
import { fixtureSignedReport } from "./fixtures/contracts";

afterEach(cleanup);
it("distinguishes unsigned preview from failed attribution", () => {
  const view = render(<LiquidityIdentityProof />);
  expect(screen.getByText("Liquidity attribution: unsigned")).toBeTruthy();
  view.rerender(<LiquidityIdentityProof proof={{ status: "FAILED", reason: "Identity unavailable" }} />);
  expect(screen.getByText("Liquidity attribution: FAIL")).toBeTruthy();
  expect(screen.getByText(/report was withheld/)).toBeTruthy();
  expect(screen.queryByText(/Exact report signed/)).toBeNull();
});
it("shows recorded proof fields and the limited meaning of server verification", () => {
  const signedReport = { ...fixtureSignedReport, report: { ...fixtureSignedReport.report, role: "liquidity", identitySnapshot: { ...fixtureSignedReport.report.identitySnapshot, ensName: "liquidity.aura-test.eth", role: "liquidity" } } };
  const proof = LiquidityIdentitySchema.parse({ status: "VERIFIED", signedReport });
  render(<LiquidityIdentityProof proof={proof} />);
  expect(screen.getByText("Liquidity attribution: VERIFIED")).toBeTruthy();
  expect(screen.getByText("liquidity.aura-test.eth")).toBeTruthy();
  expect(screen.getByText(signedReport.reportHash)).toBeTruthy();
  expect(screen.getByText(/other five reports remain unsigned/)).toBeTruthy();
  expect(screen.getByText(/Signature and historical snapshot verified/)).toBeTruthy();
});
