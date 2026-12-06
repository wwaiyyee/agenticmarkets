import { describe, expect, it, vi } from "vitest";
import { SwapQuoteSchema } from "@/shared/schemas";
import { quoteSaucerSwap } from "@/modules/web3/saucerswap/quote";

/**
 * Opt-in live check: AURA_LIVE=1 npx vitest run tests/live/saucerswap-quote.live.test.ts
 * Free, read-only mirror contract calls on Hedera Testnet. Never signs or submits.
 * Skipped by default so CI makes no network requests.
 */
describe.skipIf(process.env.AURA_LIVE !== "1")("LIVE SaucerSwap Testnet quote", () => {
  it("quotes 1 HBAR to SAUCE through the verified V1 router", async () => {
    vi.unstubAllGlobals(); // tests/setup.ts disables HTTP for unit tests
    const quote = await quoteSaucerSwap({
      investigationId: "live-quote-check", userAddress: "0x0000000000000000000000000000000000000001", network: "hedera-testnet",
      executionMode: "AGENT_AUTONOMOUS", tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000", slippageBps: 100,
      createdAt: new Date().toISOString(), schemaVersion: "1.0.0",
    }, { actor: process.env.HEDERA_AGENT_ACCOUNT_ID || "0.0.11749638" });
    expect(SwapQuoteSchema.parse(quote).provenance).toBe("LIVE");
    expect(BigInt(quote.expectedOut)).toBeGreaterThan(0n);
    console.info(JSON.stringify({ expectedOut: quote.expectedOut, minOut: quote.minOut, priceImpactBps: quote.priceImpactBps, routeDigest: quote.routeDigest, createdAt: quote.createdAt }));
  });
});
