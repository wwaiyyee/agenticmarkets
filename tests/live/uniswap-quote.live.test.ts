import { describe, expect, it, vi } from "vitest";
import { SwapQuoteSchema } from "@/shared/schemas";
import { quoteUniswap } from "@/modules/web3/uniswap/quote";

/**
 * Opt-in live check (needs UNISWAP_API_KEY):
 *   AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-quote.live.test.ts
 * One free, read-only Trading API quote on Ethereum Sepolia. Never signs or submits.
 * Skipped by default so CI makes no network requests and needs no credential.
 */
describe.skipIf(process.env.AURA_LIVE !== "1" || !process.env.UNISWAP_API_KEY)("LIVE Uniswap Sepolia quote", () => {
  it("quotes 0.001 ETH to USDC as a CLASSIC Universal Router route", async () => {
    vi.unstubAllGlobals(); // tests/setup.ts disables HTTP for unit tests
    const { quote } = await quoteUniswap({
      investigationId: "live-quote-check", userAddress: "0x67F8D4755D146031206683c26EE1CCAe93e22579", network: "ethereum-sepolia",
      executionMode: "USER_SIGNED", tokenIn: "0x0000000000000000000000000000000000000000",
      tokenOut: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", amountIn: "1000000000000000", slippageBps: 100,
      createdAt: new Date().toISOString(), schemaVersion: "1.0.0",
    }, { apiKey: process.env.UNISWAP_API_KEY ?? "" });
    expect(SwapQuoteSchema.parse(quote).provenance).toBe("LIVE");
    expect(BigInt(quote.minOut)).toBeGreaterThan(0n);
    console.info(JSON.stringify({ expectedOut: quote.expectedOut, minOut: quote.minOut, priceImpactBps: quote.priceImpactBps, routeSummary: quote.routeSummary, routeDigest: quote.routeDigest }));
  });
});
