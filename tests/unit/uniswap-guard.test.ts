import { describe, expect, it } from "vitest";
import type { ApprovedTradeIntent, SwapQuote } from "@/shared/types";
import { checkUserIntent, USER_LANE_LIMITS, type UserGuardContext } from "@/modules/web3/uniswap/guard";
import { uniswapRouteDigest, type UniswapProviderQuote } from "@/modules/web3/uniswap/quote";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";

const NOW = Date.parse("2026-12-06T03:00:00.000Z");
const USER = "0x3333333333333333333333333333333333333333";
const ETH = "0x0000000000000000000000000000000000000000";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";
const ROUTER = "0x7E4f6c5e954Da5c61B3423D81E2277431Ac043f3";

const providerQuote: UniswapProviderQuote = {
  chainId: 11155111, swapper: USER, tradeType: "EXACT_INPUT", slippage: 1, quoteId: "provider-q-1",
  input: { amount: "1000000000000000", token: ETH }, output: { amount: "46767107", token: USDC, recipient: USER, minimumAmount: "46299435" },
};
const core = { actor: USER, tokenIn: ETH, tokenOut: USDC, amountIn: "1000000000000000", expectedOut: "46767107", minOut: "46299435" };
const quote: SwapQuote = {
  ...core, quoteId: "q-1", provenance: "LIVE", network: "ethereum-sepolia", provider: "uniswap-trading-api", routeSummary: "ETH -> USDC",
  priceImpactBps: 30, feeAmount: "449234291264", feeUnit: "wei", createdAt: "2026-12-06T02:59:50.000Z", expiresAt: "2026-12-06T03:00:20.000Z",
  routeDigest: uniswapRouteDigest(core, providerQuote),
};
const intent: ApprovedTradeIntent = {
  ...fixtureLiveApprovedIntent, network: "ethereum-sepolia", chainId: 11155111, executionMode: "USER_SIGNED", actor: USER, recipient: USER,
  allowlistedRouter: ROUTER, tokenIn: ETH, tokenOut: USDC, amountIn: "1000000000000000", minOut: "46299435", slippageBps: 100,
  quoteId: "q-1", quoteDigest: quote.routeDigest, decisionHash: "d".repeat(64), auditProofRef: "decision-finalized:inv-1",
  expiresAt: "2026-12-06T03:05:00.000Z",
};
const ctx: UserGuardContext = {
  now: NOW, executionEnabled: true, sessionAddress: USER, quote, providerQuote,
  decisionAudit: { eventId: "decision-finalized:inv-1", eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: "d".repeat(64) },
};

function violations(patchIntent: Partial<ApprovedTradeIntent> = {}, patchCtx: Partial<UserGuardContext> = {}) {
  const result = checkUserIntent({ ...intent, ...patchIntent }, { ...ctx, ...patchCtx });
  return result.allowed ? [] : result.violations;
}

describe("user-signed Uniswap lane guard", () => {
  it("allows an intent bound to the stored quote, provider quote and audit record", () => {
    expect(checkUserIntent(intent, ctx)).toEqual({ allowed: true, intent, quote, providerQuote });
  });

  it("compares addresses case-insensitively", () => {
    expect(violations({ tokenOut: USDC.toLowerCase(), allowlistedRouter: ROUTER.toLowerCase() }, { sessionAddress: USER.toUpperCase().replace("0X", "0x") })).toEqual([]);
  });

  it.each([
    ["execution disabled", {}, { executionEnabled: false }],
    ["no session", {}, { sessionAddress: undefined }],
    ["other session wallet", {}, { sessionAddress: "0x4444444444444444444444444444444444444444" }],
    ["other recipient", { recipient: "0x4444444444444444444444444444444444444444" }, {}],
    ["Hedera network", { network: "hedera-testnet", chainId: 296 } as Partial<ApprovedTradeIntent>, {}],
    ["autonomous mode", { executionMode: "AGENT_AUTONOMOUS" } as Partial<ApprovedTradeIntent>, {}],
    ["unverified router", { allowlistedRouter: "0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD" }, {}],
    ["ERC-20 input", { tokenIn: "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14" }, {}],
    ["non-allowlisted output", { tokenOut: "0x1f9840a85d5aF5bf1D1762F925BDADdC4201F984" }, {}],
    ["over amount cap", { amountIn: (USER_LANE_LIMITS.maxAmountInWei + 1n).toString() }, {}],
    ["excess slippage", { slippageBps: 101 }, {}],
    ["expired intent", { expiresAt: "2026-12-06T03:00:00.000Z" }, {}],
    ["missing quote", {}, { quote: null }],
    ["fixture quote", {}, { quote: { ...quote, provenance: "TEST_FIXTURE" as const } }],
    ["SaucerSwap quote", {}, { quote: { ...quote, provider: "saucerswap-v1" } }],
    ["expired quote", {}, { quote: { ...quote, expiresAt: "2026-12-06T02:59:59.000Z" } }],
    ["different quote id", { quoteId: "q-2" }, {}],
    ["different quote digest", { quoteDigest: "e".repeat(64) }, {}],
    ["quote amount differs", {}, { quote: { ...quote, amountIn: "1000000000000001" } }],
    ["quote for other wallet", {}, { quote: { ...quote, actor: "0x4444444444444444444444444444444444444444" } }],
    ["relaxed minOut", { minOut: "46299434" }, {}],
    ["minOut above quote", { minOut: "46767108" }, {}],
    ["missing provider quote", {}, { providerQuote: null }],
    ["swapped provider quote", {}, { providerQuote: { ...providerQuote, quoteId: "provider-q-2" } }],
    ["missing audit", {}, { decisionAudit: null }],
    ["unverified audit", {}, { decisionAudit: { ...ctx.decisionAudit!, state: "SUBMITTED" } }],
    ["wrong audit event type", {}, { decisionAudit: { ...ctx.decisionAudit!, eventType: "PREDICTION_COMMITTED" } }],
    ["audit digest mismatch", { decisionHash: "c".repeat(64) }, {}],
    ["audit reference mismatch", { auditProofRef: "decision-finalized:inv-2" }, {}],
  ] as [string, Partial<ApprovedTradeIntent>, Partial<UserGuardContext>][])("blocks %s", (_label, patchIntent, patchCtx) => {
    expect(violations(patchIntent, patchCtx).length).toBeGreaterThan(0);
  });

  it("rejects malformed or non-LIVE intents outright", () => {
    expect(checkUserIntent({ ...intent, provenance: "TEST_FIXTURE" }, ctx)).toMatchObject({ allowed: false });
    expect(checkUserIntent({}, ctx)).toMatchObject({ allowed: false });
  });

  it("reports every violated rule", () => {
    expect(violations({ slippageBps: 500, recipient: "0x4444444444444444444444444444444444444444" }, { executionEnabled: false })).toHaveLength(3);
  });
});
