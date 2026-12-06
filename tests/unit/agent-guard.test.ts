import { MongoServerError, type Collection } from "mongodb";
import { createMongoSwapReservationStore, type ExecutionReservationRecord } from "@/modules/web3/saucerswap/reservation-store";
import { describe, expect, it, vi } from "vitest";
import { decodeAbiParameters, getAddress, parseAbiParameters, pad, toEventSelector, slice, toHex } from "viem";
import { reconcileSaucerSwap } from "@/modules/web3/saucerswap/receipt";
import { entityToEvmAddress } from "@/modules/web3/saucerswap/config";
import { buildSaucerSwap } from "@/modules/web3/saucerswap/build";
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

describe("unsigned SaucerSwap call", () => {
  const alias = "0x1234567890123456789012345678901234567890";
  const association = { token_id: intent.tokenOut, freeze_status: "UNFROZEN", kyc_status: "NOT_APPLICABLE" };
  function mirror(tokens: unknown[], account = TRADER): typeof fetch {
    return async url => Response.json(String(url).includes("/tokens?") ? { tokens } : { account, evm_address: alias, deleted: false });
  }
  it("uses tinybars for payable HBAR and the actual EVM alias for the recipient", async () => {
    const tx = await buildSaucerSwap({ ...intent, expiresAt: "2026-12-06T03:05:00.000Z" }, ctx, mirror([association]), () => NOW);
    expect(tx.contractId?.toString()).toBe("0.0.19264");
    expect(tx.payableAmount?.toTinybars().toString()).toBe(intent.amountIn);
    const data = toHex(tx.functionParameters!);
    expect(data.slice(0, 10)).toBe("0x7ff36ab5");
    const args = decodeAbiParameters(parseAbiParameters("uint256,address[],address,uint256"), slice(data, 4));
    expect(args).toEqual([55132144n, [15058, 1183558].map(n => getAddress("0x" + n.toString(16).padStart(40, "0"))), alias, BigInt(Date.parse(quote.expiresAt) / 1000)]);
  });
  it("sets the configured gas limit, maximum fee and a single non-regenerating attempt", async () => {
    const tx = await buildSaucerSwap(intent, ctx, mirror([association]), () => NOW);
    expect(tx.gas?.toString()).toBe(String(AGENT_LANE_LIMITS.gasLimit));
    expect(tx.maxTransactionFee?.toTinybars().toString()).toBe(AGENT_LANE_LIMITS.maxTxFeeTinybars.toString());
    expect(tx.regenerateTransactionId).toBe(false);
    const larger = await buildSaucerSwap(intent, { ...ctx, limits: { ...AGENT_LANE_LIMITS, gasLimit: 600_000, maxTxFeeTinybars: 500_000_000n } }, mirror([association]), () => NOW);
    expect(larger.gas?.toString()).toBe("600000");
    expect(larger.maxTransactionFee?.toTinybars().toString()).toBe("500000000");
  });
  it.each([[], [{ ...association, token_id: "0.0.999" }], [{ ...association, freeze_status: "FROZEN" }]])("requires a usable association", async (...entries) => {
    await expect(buildSaucerSwap(intent, ctx, mirror(entries), () => NOW)).rejects.toThrow();
  });
  it("checks the account ID and rechecks expiry after the mirror reads", async () => {
    await expect(buildSaucerSwap(intent, ctx, mirror([association], "0.0.8888"), () => NOW)).rejects.toThrow("mismatch");
    let calls = 0;
    await expect(buildSaucerSwap(intent, ctx, mirror([association]), () => calls++ ? NOW + 21000 : NOW)).rejects.toThrow("expired");
  });
});

describe("native SaucerSwap receipt reconciliation", () => {
  const alias = "0x1234567890123456789012345678901234567890";
  const saved = { executionId: "exec-1", tradingAddress: alias, transactionId: TRADER + "@1796525999.000000001", quote, intent };
  const timestamp = String(NOW / 1000) + ".123456789";
  const id = TRADER + "-1796525999-000000001";
  const record = { transaction_id: id, name: "CONTRACTCALL", result: "SUCCESS", nonce: 0, scheduled: false,
    entity_id: intent.allowlistedRouter, consensus_timestamp: timestamp, charged_tx_fee: 3200 };
  const log = { address: entityToEvmAddress(intent.tokenOut), index: 1, topics: [
    toEventSelector("Transfer(address,address,uint256)"), pad(entityToEvmAddress("0.0.456"), { size: 32 }), pad(alias, { size: 32 }),
  ], data: toHex(55689035n, { size: 32 }) };
  async function evidence(patch = {}, txPatch = {}, status = 200) {
    const tx = await buildSaucerSwap(intent, ctx, async url => Response.json(String(url).includes("/tokens?")
      ? { tokens: [{ token_id: intent.tokenOut, freeze_status: "UNFROZEN", kyc_status: "GRANTED" }] }
      : { account: TRADER, deleted: false, evm_address: alias }), () => NOW);
    return reconcileSaucerSwap(saved, async url => Response.json(String(url).includes("/transactions/")
      ? { transactions: [{ ...record, ...txPatch }] }
      : { result: "SUCCESS", status: "0x1", timestamp, amount: 100000000, from: alias,
        to: entityToEvmAddress(intent.allowlistedRouter), contract_id: intent.allowlistedRouter,
        function_parameters: toHex(tx.functionParameters!), logs: [log], ...patch }, { status }));
  }
  it("confirms the intended call and measures the recipient's net token transfer", async () => {
    expect(await evidence()).toMatchObject({ verified: true, actualAmountOut: "55689035", actualAmountIn: "100000000", feeAmount: "3200", blockOrConsensusRef: timestamp });
  });
  it("accepts the payer's long-zero sender address, as the live mirror reports it", async () => {
    expect(await evidence({ from: entityToEvmAddress(TRADER) })).toMatchObject({ status: "CONFIRMED", verified: true });
    const longZeroLog = { ...log, topics: [log.topics[0], log.topics[1], pad(entityToEvmAddress(TRADER), { size: 32 })] };
    expect(await evidence({ logs: [longZeroLog] })).toMatchObject({ status: "CONFIRMED", actualAmountOut: "55689035" });
  });
  it.each([{ amount: 1 }, { from: entityToEvmAddress("0.0.8888") }, { function_parameters: "0x" }, { timestamp: "1.000000000" },
    { to: alias }, { logs: [] }, { logs: [log, log] }, { logs: [{ ...log, data: toHex(1, { size: 32 }) }] },
    { logs: [log, { ...log, index: 2, topics: [log.topics[0], log.topics[2], log.topics[1]] }] },
    { logs: [{ ...log, address: alias }] }])("leaves mismatched evidence unverified", async patch => {
    expect(await evidence(patch)).toMatchObject({ verified: false, status: "UNKNOWN" });
  });
  it("recognizes a matching reverted call and leaves partial or unrelated reads unknown", async () => {
    expect(await evidence({ status: "0x0", result: "CONTRACT_REVERT_EXECUTED", logs: [] }, { result: "CONTRACT_REVERT_EXECUTED" })).toMatchObject({ status: "REVERTED", verified: false });
    expect((await evidence({}, { transaction_id: "other" })).status).toBe("UNKNOWN");
    expect((await evidence({}, {}, 206)).status).toBe("UNKNOWN");
    expect((await evidence({}, {}, 404)).status).toBe("UNKNOWN");
  });
});

describe("execution reservation recovery", () => {
  const original = { executionId: "execution-1", tradingAddress: "0x1234567890123456789012345678901234567890",
    transactionId: TRADER + "@1796525999.000000001", quote, intent };
  function harness() {
    const rows: ExecutionReservationRecord[] = [];
    const col = {
      insertOne: vi.fn(async (record: ExecutionReservationRecord) => {
        if (rows.some(r => r.intentId === record.intentId || r.executionId === record.executionId ||
          r.transactionRef === record.transactionRef)) throw new MongoServerError({ code: 11000, message: "duplicate" });
        rows.push(structuredClone(record));
        return { acknowledged: true };
      }),
      findOne: vi.fn(async ({ intentId }: { intentId: string }) => rows.find(row => row.intentId === intentId) ?? null),
    };
    const reopen = () => createMongoSwapReservationStore(col as unknown as Collection<ExecutionReservationRecord>);
    return { col, reopen, rows };
  }
  it("recovers an immutable snapshot across store instances and gives only one caller the claim", async () => {
    const { col, reopen } = harness();
    expect((await Promise.all([reopen().reserve(original), reopen().reserve(original)])).sort()).toEqual(["ALREADY_RESERVED", "RESERVED"]);
    expect(await reopen().load(intent.intentId)).toEqual(original);
    expect(col.insertOne).toHaveBeenCalledWith(expect.objectContaining({ transactionRef: original.transactionId }), { writeConcern: { w: "majority", j: true } });
  });
  it("rejects changed terms, reused transaction IDs and damaged identifiers", async () => {
    const { reopen, rows } = harness();
    await reopen().reserve(original);
    await expect(reopen().reserve({ ...original, tradingAddress: "0x" + "a".repeat(40) })).rejects.toThrow("Conflicting");
    await expect(reopen().reserve({ ...original, executionId: "exec-2", intent: { ...intent, intentId: "intent-2" } })).rejects.toThrow("Conflicting");
    rows[0].transactionRef = "damaged";
    await expect(reopen().load(intent.intentId)).rejects.toThrow("disagree");
  });
  it("propagates an uncertain write and recovers the persisted attempt for reconciliation", async () => {
    const { col, rows, reopen } = harness();
    col.insertOne.mockImplementationOnce(async record => { rows.push(record); throw new Error("response lost"); });
    await expect(reopen().reserve(original)).rejects.toThrow("response lost");
    expect(await reopen().reserve(original)).toBe("ALREADY_RESERVED");
    expect(await reopen().load("absent")).toBeNull();
  });
});
