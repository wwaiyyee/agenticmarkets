import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { ApprovedTradeIntent } from "@/shared/types";
import { loadAgentLaneLimits } from "@/modules/web3/agent-limits";
import { prepareSaucerSwapCall } from "@/modules/web3/saucerswap/build";
import { SAUCERSWAP_TESTNET } from "@/modules/web3/saucerswap/config";
import { createSdkSaucerSwapSigner } from "@/modules/web3/saucerswap/execute";
import { quoteSaucerSwap } from "@/modules/web3/saucerswap/quote";
import { parseSwapReservation, reconcileSaucerSwap } from "@/modules/web3/saucerswap/receipt";

/**
 * OPERATOR SMOKE SWAP: SPENDS REAL HEDERA TESTNET HBAR FROM THE PROJECT TRADING ACCOUNT. Run
 * only with the account owner's explicit approval for one swap. It exercises the live quote,
 * the native router call builder (gas and fee caps from the configured limits), the SDK signer
 * (pre-chosen transaction ID, one attempt) and mirror reconciliation. It is NOT an AURA-approved
 * execution: no policy decision or HCS audit authorizes it, it bypasses the guard, and its
 * evidence must not be presented as WEB-05 acceptance.
 *
 *   AURA_LIVE_AGENT_SWAP=1 AURA_LIVE_AGENT_ACCOUNT=<expected trading account> \
 *     node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/saucerswap-swap.live.test.ts
 *
 * Safety: fixed 1 HBAR to SAUCE; Hedera Testnet only; the configured trading account must equal
 * the confirmed one and differ from the HCS payer; the amount must fit the configured limits;
 * the transaction ID is journaled before signing and an existing journal blocks any further swap.
 */
const AMOUNT_TINYBARS = 100_000_000n; // 1 HBAR, fixed
const SAUCE = "0.0.1183558";
const JOURNAL_DIR = ".env.saucerswap-smoke";
const JOURNAL = `${JOURNAL_DIR}/attempt.json`;
const account = process.env.HEDERA_AGENT_ACCOUNT_ID?.trim();
const enabled = process.env.AURA_LIVE_AGENT_SWAP === "1" && Boolean(account && process.env.HEDERA_AGENT_PRIVATE_KEY && process.env.AURA_LIVE_AGENT_ACCOUNT);

describe.skipIf(!enabled)("LIVE SaucerSwap autonomous operator smoke swap (spends testnet HBAR)", () => {
  it("swaps exactly 1 HBAR to SAUCE once and reconciles it on the mirror", { timeout: 180_000 }, async () => {
    vi.unstubAllGlobals(); // tests/setup.ts disables HTTP for unit tests
    expect(existsSync(JOURNAL), `${JOURNAL} exists: reconcile that attempt by transaction ID; never swap again automatically`).toBe(false);
    expect(account).toBe(process.env.AURA_LIVE_AGENT_ACCOUNT);
    expect(account).not.toBe(process.env.HEDERA_ACCOUNT_ID);
    const limits = loadAgentLaneLimits(process.env);
    expect(limits.killSwitch).toBe(false);
    expect(AMOUNT_TINYBARS).toBeLessThanOrEqual(limits.maxAmountInTinybars);
    expect(AMOUNT_TINYBARS + limits.maxTxFeeTinybars).toBeLessThanOrEqual(limits.dailyLimitTinybars);

    const quote = await quoteSaucerSwap({
      investigationId: "operator-smoke-agent-swap", userAddress: "0x0000000000000000000000000000000000000001", network: "hedera-testnet",
      executionMode: "AGENT_AUTONOMOUS", tokenIn: "HBAR", tokenOut: SAUCE, amountIn: AMOUNT_TINYBARS.toString(), slippageBps: 100,
      createdAt: new Date().toISOString(), schemaVersion: "1.0.0",
    }, { actor: account! });
    const latestDeadlineMs = Math.min(Date.parse(quote.expiresAt), Date.now() + 120_000);
    const prepared = await prepareSaucerSwapCall({ actor: account!, tokenOut: SAUCE, amountIn: quote.amountIn, minOut: quote.minOut, latestDeadlineMs, limits });
    const signer = createSdkSaucerSwapSigner({ tradingAccountId: account!, privateKey: process.env.HEDERA_AGENT_PRIVATE_KEY! });
    const transactionId = signer.newTransactionId();

    // SMOKE TEST EXPECTATIONS, not an AURA-approved intent: used only as reconciliation terms, never stored.
    const expectations: ApprovedTradeIntent = {
      intentId: `operator-smoke-agent-${Date.now()}`, investigationId: "operator-smoke-agent-swap", decisionHash: "0".repeat(64),
      reportHash: "0".repeat(64), auditProofRef: "operator-smoke:not-audited", policyVersion: "operator-smoke", actor: account!,
      network: "hedera-testnet", chainId: 296, tokenIn: "HBAR", tokenOut: SAUCE, amountIn: quote.amountIn, minOut: quote.minOut,
      slippageBps: 100, recipient: account!, allowlistedRouter: SAUCERSWAP_TESTNET.routerV1, quoteId: quote.quoteId,
      quoteDigest: quote.routeDigest, expiresAt: new Date(latestDeadlineMs).toISOString(), executionMode: "AGENT_AUTONOMOUS", provenance: "LIVE",
    };
    const reservation = parseSwapReservation({ executionId: expectations.intentId, transactionId, tradingAddress: prepared.tradingAddress, intent: expectations, quote });

    // Journal before signing: a crash or timeout afterwards must reconcile this ID, not re-swap.
    mkdirSync(JOURNAL_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(JOURNAL, JSON.stringify({ kind: "SAUCERSWAP_TESTNET_OPERATOR_SMOKE_V1", reservation, gasLimit: limits.gasLimit,
      maxTxFeeTinybars: limits.maxTxFeeTinybars.toString(), signedAt: new Date().toISOString() }, null, 2), { flag: "wx", mode: 0o600 });
    chmodSync(JOURNAL, 0o600);

    let submitError: string | null = null;
    try {
      await signer.submit(prepared.transaction, transactionId);
    } catch (error) {
      submitError = error instanceof Error ? error.name : "unknown"; // Uncertain outcome: reconcile, never resubmit.
    }
    let receipt = await reconcileSaucerSwap(reservation);
    for (const delay of [3_000, 4_000, 6_000, 8_000, 12_000]) {
      if (receipt.status !== "UNKNOWN") break;
      await new Promise(resolve => setTimeout(resolve, delay));
      receipt = await reconcileSaucerSwap(reservation);
    }
    console.info(JSON.stringify({ transactionId, submitError, expectedOut: quote.expectedOut, minOut: quote.minOut, receipt }));
    expect(receipt).toMatchObject({ status: "CONFIRMED", verified: true, actualAmountIn: AMOUNT_TINYBARS.toString() });
  });
});
