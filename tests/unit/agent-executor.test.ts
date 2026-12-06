import { describe, expect, it, vi } from "vitest";
import { pad, toEventSelector, toHex } from "viem";
import type { ContractExecuteTransaction } from "@hiero-ledger/sdk";
import type { ApprovedTradeIntent, SwapQuote } from "@/shared/types";
import { AGENT_LIMIT_DEFAULTS } from "@/modules/web3/agent-limits";
import type { DecisionAuditRecord } from "@/modules/web3/guard";
import { entityToEvmAddress } from "@/modules/web3/saucerswap/config";
import { createSaucerSwapExecutor, type SaucerSwapExecutorDeps } from "@/modules/web3/saucerswap/execute";
import type { SwapReservation } from "@/modules/web3/saucerswap/receipt";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";

const NOW = Date.parse("2026-12-06T03:00:00.000Z");
const TRADER = "0.0.7777";
const ALIAS = "0x1234567890123456789012345678901234567890";
const TX_ID = `${TRADER}@1796525999.000000001`;
const MIRROR_ID = `${TRADER}-1796525999-000000001`;
const quote: SwapQuote = {
  quoteId: "q-1", provenance: "LIVE", network: "hedera-testnet", provider: "saucerswap-v1", routeSummary: "HBAR -> SAUCE",
  actor: TRADER, tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000", expectedOut: "55689035", minOut: "55132144",
  priceImpactBps: 0, feeAmount: "300000", feeUnit: "tinybar", createdAt: "2026-12-06T02:59:50.000Z", expiresAt: "2026-12-06T03:00:20.000Z",
  routeDigest: "f".repeat(64),
};
const intent: ApprovedTradeIntent = {
  ...fixtureLiveApprovedIntent, intentId: "intent-1", network: "hedera-testnet", chainId: 296, executionMode: "AGENT_AUTONOMOUS",
  actor: TRADER, recipient: TRADER, allowlistedRouter: "0.0.19264", tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000",
  minOut: "55132144", slippageBps: 100, quoteId: "q-1", quoteDigest: "f".repeat(64), decisionHash: "d".repeat(64),
  auditProofRef: "decision-finalized:inv-1", expiresAt: "2026-12-06T03:00:20.000Z",
};
const audit: DecisionAuditRecord = { eventId: "decision-finalized:inv-1", eventType: "DECISION_FINALIZED", state: "VERIFIED", provenance: "LIVE", digest: "d".repeat(64) };

function harness(options: { indexed?: boolean; submitThrows?: boolean; budget?: "RESERVED" | "EXCEEDED" | "ALREADY_RESERVED"; flags?: { executionEnabled: boolean; autonomousEnabled: boolean } } = {}) {
  const events: string[] = [];
  const saved = new Map<string, SwapReservation>();
  let calldata = "0x";
  const signer = {
    newTransactionId: vi.fn(() => TX_ID),
    submit: vi.fn(async (tx: ContractExecuteTransaction, id: string) => {
      events.push(`submit:${id}`);
      calldata = toHex(tx.functionParameters!);
      if (options.submitThrows) throw new Error("timeout");
    }),
  };
  const reservations = {
    reserve: vi.fn(async (r: SwapReservation) => {
      events.push("reserve");
      if (saved.has(r.intent.intentId)) return "ALREADY_RESERVED" as const;
      saved.set(r.intent.intentId, r);
      return "RESERVED" as const;
    }),
    load: vi.fn(async (id: string) => saved.get(id) ?? null),
  };
  const budget = { reserve: vi.fn(async () => { events.push("budget"); return options.budget ?? "RESERVED"; }) };
  const timestamp = `${NOW / 1000}.123456789`;
  const fetchFn = vi.fn<typeof fetch>(async url => {
    const u = String(url);
    if (u.includes("/tokens?")) return Response.json({ tokens: [{ token_id: intent.tokenOut, freeze_status: "UNFROZEN", kyc_status: "NOT_APPLICABLE" }] });
    if (u.includes("/accounts/")) return Response.json({ account: TRADER, deleted: false, evm_address: ALIAS });
    if (!options.indexed && options.indexed !== undefined) return Response.json({}, { status: 404 });
    if (u.includes("/transactions/")) return Response.json({ transactions: [{ transaction_id: MIRROR_ID, name: "CONTRACTCALL", result: "SUCCESS", nonce: 0, scheduled: false, entity_id: "0.0.19264", consensus_timestamp: timestamp, charged_tx_fee: 5_000_000 }] });
    return Response.json({
      result: "SUCCESS", status: "0x1", timestamp, amount: 100000000, from: entityToEvmAddress(TRADER), to: entityToEvmAddress("0.0.19264"),
      contract_id: "0.0.19264", function_parameters: calldata,
      logs: [{ address: entityToEvmAddress(intent.tokenOut), index: 1, data: toHex(55689035n, { size: 32 }),
        topics: [toEventSelector("Transfer(address,address,uint256)"), pad(entityToEvmAddress("0.0.2656382"), { size: 32 }), pad(ALIAS, { size: 32 })] }],
    });
  });
  const deps: SaucerSwapExecutorDeps = {
    tradingAccountId: TRADER, limits: AGENT_LIMIT_DEFAULTS, flags: () => options.flags ?? { executionEnabled: true, autonomousEnabled: true },
    loadQuote: async id => (id === quote.quoteId ? quote : null), loadDecisionAudit: async id => (id === audit.eventId ? audit : null),
    reservations, budget, signer, fetchFn, clock: () => NOW, sleep: async () => undefined, reconcileDelaysMs: [1, 1], newExecutionId: () => "exec-1",
  };
  return { deps, events, signer, reservations, budget, fetchFn, saved, executor: createSaucerSwapExecutor(deps) };
}

describe("autonomous SaucerSwap executor", () => {
  it("guards, reserves budget and the attempt before signing once, then confirms from the mirror", async () => {
    const h = harness();
    const receipt = await h.executor.execute(intent);
    expect(h.events).toEqual(["budget", "reserve", `submit:${TX_ID}`]);
    expect(h.budget.reserve).toHaveBeenCalledWith(expect.objectContaining({
      account: TRADER, intentId: "intent-1", amountTinybars: 100_000_000n + AGENT_LIMIT_DEFAULTS.maxTxFeeTinybars, limitTinybars: AGENT_LIMIT_DEFAULTS.dailyLimitTinybars,
    }));
    expect(h.saved.get("intent-1")).toMatchObject({ executionId: "exec-1", transactionId: TX_ID, tradingAddress: ALIAS });
    expect(receipt).toMatchObject({ status: "CONFIRMED", verified: true, actualAmountOut: "55689035", transactionRef: TX_ID, executionId: "exec-1" });
  });

  it.each([
    ["execution disabled", { flags: { executionEnabled: false, autonomousEnabled: true } }],
    ["autonomous disabled", { flags: { executionEnabled: true, autonomousEnabled: false } }],
  ])("blocks with %s before any budget, reservation or signing", async (_label, options) => {
    const h = harness(options);
    await expect(h.executor.execute(intent)).rejects.toMatchObject({ code: "BLOCKED" });
    expect(h.events).toEqual([]);
  });

  it("blocks on the configured kill switch, a missing audit and a malformed intent", async () => {
    const h = harness();
    const killed = createSaucerSwapExecutor({ ...h.deps, limits: { ...AGENT_LIMIT_DEFAULTS, killSwitch: true } });
    await expect(killed.execute(intent)).rejects.toMatchObject({ code: "BLOCKED", violations: expect.arrayContaining(["Autonomous execution kill switch is active."]) });
    const noAudit = createSaucerSwapExecutor({ ...h.deps, loadDecisionAudit: async () => null });
    await expect(noAudit.execute(intent)).rejects.toMatchObject({ code: "BLOCKED" });
    await expect(h.executor.execute({ ...intent, amountIn: "-1" })).rejects.toMatchObject({ code: "BLOCKED" });
    expect(h.signer.submit).not.toHaveBeenCalled();
  });

  it("stops when the daily budget is exhausted, before reserving or signing", async () => {
    const h = harness({ budget: "EXCEEDED" });
    await expect(h.executor.execute(intent)).rejects.toMatchObject({ code: "BUDGET_EXCEEDED" });
    expect(h.events).toEqual(["budget"]);
  });

  it("only reconciles an intent that already has a reservation", async () => {
    const h = harness();
    await h.executor.execute(intent);
    const again = await h.executor.execute(intent);
    expect(again).toMatchObject({ status: "CONFIRMED" });
    expect(h.signer.submit).toHaveBeenCalledTimes(1);
    expect(h.budget.reserve).toHaveBeenCalledTimes(1);
  });

  it("reconciles by transaction ID after an uncertain submission instead of resubmitting", async () => {
    const h = harness({ submitThrows: true });
    await expect(h.executor.execute(intent)).resolves.toMatchObject({ status: "CONFIRMED", transactionRef: TX_ID });
    expect(h.signer.submit).toHaveBeenCalledTimes(1);
  });

  it("returns UNKNOWN while the mirror has not indexed the transaction, keeping the reservation", async () => {
    const h = harness({ indexed: false });
    await expect(h.executor.execute(intent)).resolves.toMatchObject({ status: "UNKNOWN", verified: false });
    expect(h.saved.has("intent-1")).toBe(true);
    await expect(h.executor.reconcileIntent("intent-1")).resolves.toMatchObject({ status: "UNKNOWN" });
    await expect(h.executor.reconcileIntent("absent")).resolves.toBeNull();
  });

  it("submits only once when two requests race for the same intent", async () => {
    const h = harness();
    const [a, b] = await Promise.all([h.executor.execute(intent), h.executor.execute(intent)]);
    expect([a.status, b.status]).toEqual(["CONFIRMED", "CONFIRMED"]);
    expect(h.signer.submit).toHaveBeenCalledTimes(1);
  });

  it("refuses to sign when the deadline passes during preparation", async () => {
    const h = harness();
    let t = NOW;
    const slow = createSaucerSwapExecutor({ ...h.deps, clock: () => (t += 7_000) - 7_000 });
    await expect(slow.execute(intent)).rejects.toThrow();
    expect(h.signer.submit).not.toHaveBeenCalled();
  });
});
