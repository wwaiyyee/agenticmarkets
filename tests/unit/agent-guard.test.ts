import { describe, expect, it } from "vitest";
import type { ApprovedTradeIntent, SwapQuote } from "@/shared/types";
import { AGENT_LANE_LIMITS, checkAgentIntent, type AgentGuardContext } from "@/modules/web3/guard";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";

const NOW = Date.parse("2026-12-06T03:00:00.000Z");
const TRADER = "0.0.7777";
const quote: SwapQuote = {
  quoteId: "q-1", provenance: "LIVE", network: "hedera-testnet", provider: "saucerswap-v1", routeSummary: "HBAR -> SAUCE",
  actor: TRADER, tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000", expectedOut: "55689035", minOut: "55132144",
  priceImpactBps: 0, feeAmount: "300000", feeUnit: "tinybar", createdAt: "2026-12-06T02:59:50.000Z", expiresAt: "2026-12-06T03:00:20.000Z",
  routeDigest: "f".repeat(64),
};
const intent: ApprovedTradeIntent = {
  ...fixtureLiveApprovedIntent, network: "hedera-testnet", chainId: 296, executionMode: "AGENT_AUTONOMOUS", actor: TRADER, recipient: TRADER,
  allowlistedRouter: "0.0.19264", tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000", minOut: "55132144", slippageBps: 100,
  quoteId: "q-1", quoteDigest: "f".repeat(64), decisionHash: "d".repeat(64), auditProofRef: "decision-finalized:inv-1",
  expiresAt: "2026-12-06T03:00:20.000Z",
};
const ctx: AgentGuardContext = {
  now: NOW, executionEnabled: true, autonomousEnabled: true, killSwitch: false, tradingAccountId: TRADER, quote,
  decisionAudit: { eventId: "decision-finalized:inv-1", eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: "d".repeat(64) },
};

function violations(patchIntent: Partial<ApprovedTradeIntent> = {}, patchCtx: Partial<AgentGuardContext> = {}) {
  const result = checkAgentIntent({ ...intent, ...patchIntent }, { ...ctx, ...patchCtx });
  return result.allowed ? [] : result.violations;
}

describe("autonomous lane guard", () => {
  it("allows an intent that matches the stored quote, audit record and caps", () => {
    expect(checkAgentIntent(intent, ctx)).toEqual({ allowed: true, intent });
  });

  it.each([
    ["execution disabled", {}, { executionEnabled: false }],
    ["autonomous disabled", {}, { autonomousEnabled: false }],
    ["kill switch", {}, { killSwitch: true }],
    ["no trading account", {}, { tradingAccountId: undefined }],
    ["wrong actor", { actor: "0.0.8888" }, {}],
    ["wrong recipient", { recipient: "0.0.8888" }, {}],
    ["unverified router", { allowlistedRouter: "0.0.1414040" }, {}],
    ["non-HBAR input", { tokenIn: "0.0.15058" }, {}],
    ["non-allowlisted output", { tokenOut: "0.0.999" }, {}],
    ["over per-swap cap", { amountIn: (AGENT_LANE_LIMITS.maxAmountInTinybars + 1n).toString() }, {}],
    ["excess slippage", { slippageBps: 101 }, {}],
    ["expired intent", { expiresAt: "2026-12-06T03:00:00.000Z" }, {}],
    ["Sepolia network", { network: "ethereum-sepolia", chainId: 11155111 } as Partial<ApprovedTradeIntent>, {}],
    ["user-signed mode", { executionMode: "USER_SIGNED" } as Partial<ApprovedTradeIntent>, {}],
    ["missing quote", {}, { quote: null }],
    ["fixture quote", {}, { quote: { ...quote, provenance: "TEST_FIXTURE" as const } }],
    ["expired quote", {}, { quote: { ...quote, expiresAt: "2026-12-06T02:59:59.000Z" } }],
    ["different quote digest", { quoteDigest: "e".repeat(64) }, {}],
    ["quote amount differs", {}, { quote: { ...quote, amountIn: "100000001" } }],
    ["relaxed minOut", { minOut: "55132143" }, {}],
    ["minOut above quote", { minOut: "55689036" }, {}],
    ["missing audit", {}, { decisionAudit: null }],
    ["unverified audit", {}, { decisionAudit: { ...ctx.decisionAudit!, state: "SUBMITTED" } }],
    ["wrong audit event type", {}, { decisionAudit: { ...ctx.decisionAudit!, eventType: "PREDICTION_COMMITTED" } }],
    ["audit digest mismatch", { decisionHash: "c".repeat(64) }, {}],
    ["audit reference mismatch", { auditProofRef: "decision-finalized:inv-2" }, {}],
  ] as [string, Partial<ApprovedTradeIntent>, Partial<AgentGuardContext>][])("blocks %s", (_label, patchIntent, patchCtx) => {
    expect(violations(patchIntent, patchCtx).length).toBeGreaterThan(0);
  });

  it("rejects malformed or non-LIVE intents outright", () => {
    expect(checkAgentIntent({ ...intent, provenance: "TEST_FIXTURE" }, ctx)).toMatchObject({ allowed: false });
    expect(checkAgentIntent({}, ctx)).toMatchObject({ allowed: false });
  });

  it("reports every violated rule, not just the first", () => {
    expect(violations({ amountIn: "600000000", slippageBps: 500 }, { killSwitch: true })).toHaveLength(4);
  });
});
