import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createPublicClient, createWalletClient, http, keccak256, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import type { ApprovedTradeIntent } from "@/shared/types";
import { UNISWAP_SEPOLIA } from "@/modules/web3/uniswap/config";
import { buildCheckedUniswapSwap } from "@/modules/web3/uniswap/prepare";
import { quoteUniswap } from "@/modules/web3/uniswap/quote";
import { verifyUniswapReceipt } from "@/modules/web3/uniswap/receipt";

/**
 * OPERATOR SMOKE SWAP: SPENDS REAL SEPOLIA TESTNET ETH. Run only with the wallet owner's
 * explicit approval for one swap. This is a provider integration test of the quote, decoder,
 * deadline and receipt code. It is NOT an AURA-approved execution: no policy decision or HCS
 * audit record authorizes it, and its evidence must not be presented as WEB-03 acceptance.
 *
 *   AURA_LIVE_SWAP=1 AURA_LIVE_SWAP_ADDRESS=<expected wallet> AURA_SEPOLIA_SWAPPER_KEY=<key> \
 *     node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-swap.live.test.ts
 *
 * Safety: fixed 0.001 ETH; Sepolia only; the key must derive the expected address; the provider
 * transaction must pass the strict decoder; one attempt, never retried; the signed hash is
 * journaled before broadcast and an existing journal blocks any further swap.
 */
const AMOUNT_WEI = 1_000_000_000_000_000n; // 0.001 ETH, fixed
const JOURNAL_DIR = ".env.uniswap-smoke";
const JOURNAL = `${JOURNAL_DIR}/attempt.json`;
const key = process.env.AURA_SEPOLIA_SWAPPER_KEY?.trim().replace(/^0x/, "");
const enabled = process.env.AURA_LIVE_SWAP === "1" && Boolean(key && process.env.AURA_LIVE_SWAP_ADDRESS && process.env.UNISWAP_API_KEY && process.env.SEPOLIA_RPC_URL);

describe.skipIf(!enabled)("LIVE Uniswap Sepolia operator smoke swap (spends testnet ETH)", () => {
  it("swaps exactly 0.001 ETH to USDC once and verifies the receipt", { timeout: 300_000 }, async () => {
    vi.unstubAllGlobals(); // tests/setup.ts disables HTTP for unit tests
    expect(existsSync(JOURNAL), `${JOURNAL} exists: reconcile that attempt by hash; never swap again automatically`).toBe(false);
    const rpcUrl = process.env.SEPOLIA_RPC_URL!;
    const apiKey = process.env.UNISWAP_API_KEY!;
    const account = privateKeyToAccount(`0x${key}` as Hex);
    expect(account.address.toLowerCase()).toBe(process.env.AURA_LIVE_SWAP_ADDRESS!.toLowerCase());
    const publicClient = createPublicClient({ chain: sepolia, transport: http(rpcUrl) });
    const walletClient = createWalletClient({ account, chain: sepolia, transport: http(rpcUrl) });
    expect(await publicClient.getChainId()).toBe(UNISWAP_SEPOLIA.chainId);
    const balanceBefore = await publicClient.getBalance({ address: account.address });
    expect(balanceBefore).toBeGreaterThan(AMOUNT_WEI * 3n);

    const now = Date.now();
    const { quote, providerQuote } = await quoteUniswap({
      investigationId: "operator-smoke-swap", userAddress: account.address, network: "ethereum-sepolia", executionMode: "USER_SIGNED",
      tokenIn: UNISWAP_SEPOLIA.nativeEth, tokenOut: UNISWAP_SEPOLIA.allowedTokenOut[0], amountIn: AMOUNT_WEI.toString(), slippageBps: 100,
      createdAt: new Date(now).toISOString(), schemaVersion: "1.0.0",
    }, { apiKey });
    const latestDeadline = BigInt(Math.floor(now / 1000) + 300);
    const swap = await buildCheckedUniswapSwap({
      actor: account.address, recipient: account.address, tokenOut: quote.tokenOut, amountIn: quote.amountIn, minOut: quote.minOut,
      latestDeadline, nowMs: Date.now(), providerQuote,
    }, { apiKey });
    expect(BigInt(swap.value)).toBe(AMOUNT_WEI);

    const request = await walletClient.prepareTransactionRequest({
      to: UNISWAP_SEPOLIA.universalRouter, data: swap.calldata as Hex, value: AMOUNT_WEI, chain: sepolia,
    });
    const signed = await walletClient.signTransaction(request);
    const txHash = keccak256(signed);
    // Journal before broadcast: a crash or timeout afterwards must reconcile this hash, not re-swap.
    mkdirSync(JOURNAL_DIR, { recursive: true, mode: 0o700 });
    writeFileSync(JOURNAL, JSON.stringify({
      kind: "UNISWAP_SEPOLIA_OPERATOR_SMOKE_V1", txHash, from: account.address, amountIn: AMOUNT_WEI.toString(), minOut: quote.minOut,
      route: swap.route, deadline: swap.deadline.toString(), quoteId: quote.quoteId, routeDigest: quote.routeDigest, calldata: swap.calldata,
      signedAt: new Date().toISOString(),
    }, null, 2), { flag: "wx", mode: 0o600 });
    chmodSync(JOURNAL, 0o600);

    const sent = await publicClient.sendRawTransaction({ serializedTransaction: signed });
    expect(sent.toLowerCase()).toBe(txHash.toLowerCase());
    await publicClient.waitForTransactionReceipt({ hash: txHash, confirmations: 2, timeout: 240_000 });

    // SMOKE TEST EXPECTATIONS, not an AURA-approved intent: used only as verification terms.
    const expectations: ApprovedTradeIntent = {
      intentId: `operator-smoke-${now}`, investigationId: "operator-smoke-swap", decisionHash: "0".repeat(64), reportHash: "0".repeat(64),
      auditProofRef: "operator-smoke:not-audited", policyVersion: "operator-smoke", actor: account.address, network: "ethereum-sepolia",
      chainId: 11155111, tokenIn: quote.tokenIn, tokenOut: quote.tokenOut, amountIn: quote.amountIn, minOut: quote.minOut, slippageBps: 100,
      recipient: account.address, allowlistedRouter: UNISWAP_SEPOLIA.universalRouter, quoteId: quote.quoteId, quoteDigest: quote.routeDigest,
      expiresAt: new Date(Number(latestDeadline) * 1000).toISOString(), executionMode: "USER_SIGNED", provenance: "LIVE",
    };
    const receipt = await verifyUniswapReceipt({ executionId: `operator-smoke-${now}`, intent: expectations, txHash, preparedCalldata: swap.calldata }, { rpcUrl });
    console.info(JSON.stringify({ txHash, route: swap.route, expectedOut: quote.expectedOut, minOut: quote.minOut, receipt }));
    expect(receipt).toMatchObject({ status: "CONFIRMED", verified: true, actualAmountIn: AMOUNT_WEI.toString() });
  });
});
