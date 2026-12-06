import { describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "@/lib/errors";
import type { ApprovedTradeIntent, SwapQuote } from "@/shared/types";
import type { DecisionAuditRecord } from "@/modules/web3/guard";
import { createUniswapUserLane } from "@/modules/web3/uniswap/lane";
import type { PreparedSwap } from "@/modules/web3/uniswap/prepared-store";
import { uniswapRouteDigest, type UniswapProviderQuote } from "@/modules/web3/uniswap/quote";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";
import { CAPTURED_SEPOLIA_SWAP as C } from "../fixtures/uniswap-sepolia";

const ETH = "0x0000000000000000000000000000000000000000";
const USER = C.from;
const NOW = Number(C.deadline - 600n) * 1000;
const providerQuote: UniswapProviderQuote = {
  chainId: 11155111, swapper: USER, tradeType: "EXACT_INPUT", slippage: 1, quoteId: "provider-q-1",
  input: { amount: C.value, token: ETH }, output: { amount: "46767107", token: C.tokenOut, recipient: USER, minimumAmount: C.minOut.toString() },
};
const core = { actor: USER, tokenIn: ETH, tokenOut: C.tokenOut, amountIn: C.value, expectedOut: "46767107", minOut: C.minOut.toString() };
const quote: SwapQuote = {
  ...core, quoteId: "q-1", provenance: "LIVE", network: "ethereum-sepolia", provider: "uniswap-trading-api", routeSummary: "ETH -> USDC",
  priceImpactBps: 30, feeAmount: null, feeUnit: null, createdAt: new Date(NOW - 5_000).toISOString(), expiresAt: new Date(NOW + 25_000).toISOString(),
  routeDigest: uniswapRouteDigest(core, providerQuote),
};
const intent: ApprovedTradeIntent = {
  ...fixtureLiveApprovedIntent, intentId: "intent-1", network: "ethereum-sepolia", chainId: 11155111, executionMode: "USER_SIGNED",
  actor: USER, recipient: USER, allowlistedRouter: C.to, tokenIn: ETH, tokenOut: C.tokenOut, amountIn: C.value, minOut: C.minOut.toString(),
  slippageBps: 100, quoteId: "q-1", quoteDigest: quote.routeDigest, decisionHash: "d".repeat(64), auditProofRef: "decision-finalized:inv-1",
  expiresAt: new Date(Number(C.deadline) * 1000).toISOString(),
};
const audit: DecisionAuditRecord = { eventId: "decision-finalized:inv-1", eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: "d".repeat(64) };

function lane(options: { executionEnabled?: boolean; apiKey?: string; rpcUrl?: string; audit?: DecisionAuditRecord | null } = {}) {
  const rows = new Map<string, PreparedSwap>();
  const prepared = {
    load: vi.fn(async (intentId: string) => rows.get(intentId) ?? null),
    save: vi.fn(async (p: PreparedSwap) => { if (!rows.has(p.intent.intentId)) rows.set(p.intent.intentId, p); return rows.get(p.intent.intentId)!; }),
  };
  const fetchFn = vi.fn<typeof fetch>(async () => ({
    ok: true, status: 200,
    json: async () => ({ requestId: "req-1", swap: { to: C.to, from: C.from, data: C.data, value: "0x038d7ea4c68000", chainId: C.chainId } }),
  }) as Response);
  const l = createUniswapUserLane({
    apiKey: "apiKey" in options ? options.apiKey : "test-key", rpcUrl: options.rpcUrl,
    executionEnabled: () => options.executionEnabled ?? true,
    loadQuote: async id => (id === "q-1" ? { quote, providerQuote } : null),
    loadDecisionAudit: async () => ("audit" in options ? options.audit ?? null : audit),
    prepared, fetchFn, clock: () => NOW, newExecutionId: () => "exec-1",
  });
  return { lane: l, prepared, fetchFn, rows };
}

describe("Uniswap user lane", () => {
  it("prepares once per intent and returns the stored transaction on repeat", async () => {
    const h = lane();
    const [tx] = await h.lane.prepare(intent, USER);
    expect(tx).toMatchObject({ intentId: "intent-1", target: C.to, calldata: C.data, from: USER });
    expect(h.prepared.save).toHaveBeenCalledWith({ executionId: "exec-1", intent, transaction: tx });
    expect(await h.lane.prepare(intent, USER)).toEqual([tx]);
    expect(h.fetchFn).toHaveBeenCalledTimes(1);
  });

  it("fails closed without a session wallet, with another wallet, with execution off or without a verified audit", async () => {
    await expect(lane().lane.prepare(intent, undefined)).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(lane().lane.prepare(intent, "0x4444444444444444444444444444444444444444")).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(lane({ executionEnabled: false }).lane.prepare(intent, USER)).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(lane({ audit: null }).lane.prepare(intent, USER)).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(lane({ audit: { ...audit, state: "SUBMITTED" } }).lane.prepare(intent, USER)).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(lane().lane.prepare({ ...intent, quoteId: "missing" }, USER)).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(lane().lane.prepare({ intentId: "x" }, USER)).rejects.toMatchObject({ code: "BLOCKED" });
  });

  it("re-runs the guard and refuses a changed intent on repeat", async () => {
    const h = lane();
    await h.lane.prepare(intent, USER);
    await expect(h.lane.prepare(intent, undefined)).rejects.toMatchObject({ code: "BLOCKED" });
    h.rows.set("intent-1", { ...h.rows.get("intent-1")!, intent: { ...intent, slippageBps: 50 } });
    await expect(h.lane.prepare(intent, USER)).rejects.toMatchObject({ code: "BLOCKED", violations: ["A different swap was already prepared for this intent."] });
  });

  it("is unavailable without its configuration and verifies only stored prepared swaps", async () => {
    await expect(lane({ apiKey: undefined }).lane.prepare(intent, USER)).rejects.toThrow(ServiceUnavailableError);
    await expect(lane().lane.verify("0x" + "a".repeat(64), "intent-1")).rejects.toThrow(ServiceUnavailableError);
    await expect(lane({ rpcUrl: "https://rpc.invalid" }).lane.verify("0x" + "a".repeat(64), "intent-1")).rejects.toThrow("No prepared swap");
  });

  it("verifies a signed transaction against the stored intent on the configured RPC", async () => {
    const h = lane({ rpcUrl: "https://rpc.invalid" });
    await h.lane.prepare(intent, USER);
    h.fetchFn.mockImplementation(async () => ({ ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result: "0x1" }) }) as Response);
    // Wrong chain from the RPC: never CONFIRMED; the receipt carries the stored execution ID.
    await expect(h.lane.verify("0x" + "a".repeat(64), "intent-1")).resolves.toMatchObject({ executionId: "exec-1", intentId: "intent-1", status: "UNKNOWN" });
    expect(h.fetchFn.mock.calls.at(-1)?.[0]).toBe("https://rpc.invalid");
  });
});
