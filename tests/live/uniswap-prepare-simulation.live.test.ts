import { describe, expect, it, vi } from "vitest";
import type { ApprovedTradeIntent } from "@/shared/types";
import { prepareUniswapSwap } from "@/modules/web3/uniswap/prepare";
import { quoteUniswap } from "@/modules/web3/uniswap/quote";

/**
 * Opt-in live check (needs UNISWAP_API_KEY and SEPOLIA_RPC_URL; the swapper needs Sepolia ETH):
 *   AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-prepare-simulation.live.test.ts
 *
 * Real quote and real /swap through prepareUniswapSwap, then an independent eth_call and
 * eth_estimateGas on Sepolia. NOTHING IS SIGNED OR BROADCAST. The approved intent and decision
 * record below are TEST INPUTS built here and never stored; they exercise the code path only
 * and are not acceptance evidence for WEB-03 (which needs a real audited decision and a
 * user-signed transaction).
 */
const SWAPPER = process.env.AURA_LIVE_SEPOLIA_SWAPPER ?? "0x67F8D4755D146031206683c26EE1CCAe93e22579";
const enabled = process.env.AURA_LIVE === "1" && Boolean(process.env.UNISWAP_API_KEY && process.env.SEPOLIA_RPC_URL);

async function rpc(method: string, params: unknown[]): Promise<{ result?: string; error?: { message?: string } }> {
  const response = await fetch(process.env.SEPOLIA_RPC_URL!, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return response.json() as Promise<{ result?: string; error?: { message?: string } }>;
}

describe.skipIf(!enabled)("LIVE Uniswap Sepolia prepare + simulation (no signing)", () => {
  it("prepares a decoded swap that Sepolia simulates without reverting", async () => {
    vi.unstubAllGlobals(); // tests/setup.ts disables HTTP for unit tests
    const apiKey = process.env.UNISWAP_API_KEY!;
    const now = Date.now();
    const { quote, providerQuote } = await quoteUniswap({
      investigationId: "live-simulation-check", userAddress: SWAPPER, network: "ethereum-sepolia", executionMode: "USER_SIGNED",
      tokenIn: "0x0000000000000000000000000000000000000000", tokenOut: "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238",
      amountIn: "1000000000000000", slippageBps: 100, createdAt: new Date(now).toISOString(), schemaVersion: "1.0.0",
    }, { apiKey });

    const testDecisionDigest = "0".repeat(64); // TEST INPUT: no real decision exists for this check.
    const intent: ApprovedTradeIntent = {
      intentId: `live-simulation-${now}`, investigationId: "live-simulation-check", decisionHash: testDecisionDigest, reportHash: "0".repeat(64),
      auditProofRef: "test-input:not-audited", policyVersion: "test-input", actor: SWAPPER, network: "ethereum-sepolia", chainId: 11155111,
      tokenIn: quote.tokenIn, tokenOut: quote.tokenOut, amountIn: quote.amountIn, minOut: quote.minOut, slippageBps: 100, recipient: SWAPPER,
      allowlistedRouter: "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3", quoteId: quote.quoteId, quoteDigest: quote.routeDigest,
      expiresAt: new Date(now + 5 * 60_000).toISOString(), executionMode: "USER_SIGNED", provenance: "LIVE",
    };
    const [tx] = await prepareUniswapSwap(intent, {
      now: Date.now(), executionEnabled: true, sessionAddress: SWAPPER, quote, providerQuote,
      decisionAudit: { eventId: intent.auditProofRef, eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: testDecisionDigest },
    }, { apiKey });

    const call = { from: tx.from, to: tx.target, data: tx.calldata, value: `0x${BigInt(tx.value).toString(16)}` };
    const simulated = await rpc("eth_call", [call, "latest"]);
    expect(simulated.error, simulated.error?.message).toBeUndefined();
    const gas = await rpc("eth_estimateGas", [call]);
    expect(gas.error, gas.error?.message).toBeUndefined();
    console.info(JSON.stringify({
      expectedOut: quote.expectedOut, minOut: quote.minOut, routeDigest: quote.routeDigest, target: tx.target, value: tx.value,
      deadline: tx.deadline, calldataBytes: (tx.calldata!.length - 2) / 2, estimatedGas: BigInt(gas.result!).toString(),
    }));
  });
});
