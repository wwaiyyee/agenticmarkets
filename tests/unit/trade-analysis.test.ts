import { describe, expect, it, vi } from "vitest";
import { BSON, MongoServerError, type Collection, type Document } from "mongodb";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { createTradeAnalysisHandlers } from "@/lib/trade-analysis";
import { createTradeAnalysisStore } from "@/lib/trade-analysis-store";
import { FeePaymentError, swapFeeTinybars } from "@/lib/service-fees";
import { createReviewHandler } from "@/lib/investigation-review";
import { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { createEnsService } from "@/modules/ens/service";
import { createWeb3Service } from "@/modules/web3/service";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import type { SwapQuote } from "@/shared/types";
import { ANALYSIS_NOW, stressFixture } from "../fixtures/ai-analysis";
import { fixtureAgentIdentity } from "../fixtures/contracts";

const OWNER = `0x${"1".repeat(40)}`;
const KEY = `0x${"1".repeat(64)}` as Hex;
const INPUT = { network: "hedera-testnet", tokenSymbol: "TEST", tokenOut: "0.0.123", amountIn: "100000000", slippageBps: 100 };
const IDEMPOTENCY = "12345678-1234-4234-9234-123456789abc";
function http(body: unknown = INPUT, origin = "https://aura.test") {
  return new Request("https://aura.test/api/investigations", { method: "POST", headers: { origin, "idempotency-key": IDEMPOTENCY }, body: JSON.stringify(body) });
}
function harness() {
  const rows = new Map<string, Document>();
  const matches = (row: Document, filter: Document) => Object.entries(filter).every(([key, value]) => row[key] === value);
  const collection = {
    insertOne: vi.fn(async (row: Document) => {
      if (rows.has(row.investigationId)) throw new MongoServerError({ message: "duplicate", code: 11000 });
      rows.set(row.investigationId, structuredClone(row)); return { acknowledged: true };
    }),
    findOne: vi.fn(async (filter: Document) => { const row = [...rows.values()].find(row => matches(row, filter)); return row ? structuredClone(row) : null; }),
    updateOne: vi.fn(async (filter: Document, update: { $set: Document } | Document[]) => {
      const row = [...rows.values()].find(row => matches(row, filter));
      if (!row) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      const fields = Array.isArray(update) ? update[0].$set : BSON.deserialize(BSON.serialize(update.$set));
      for (const [path, expression] of Object.entries(fields)) {
        const parts = path.split(".");
        let target = row;
        for (const part of parts.slice(0, -1)) target = target[part] ??= {};
        const key = parts.at(-1)!;
        const value = expression as Document;
        target[key] = Array.isArray(update) && value && "$literal" in value ? value.$literal
          : Array.isArray(update) && value?.$concatArrays ? [...(target[key] ?? []), ...value.$concatArrays[1].$literal]
          : expression;
      }
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    }),
  };
  const store = createTradeAnalysisStore(collection as unknown as Collection<Document>, () => ANALYSIS_NOW);
  const identity = { ...fixtureAgentIdentity, role: "liquidity" as const, ensName: "liquidity.aura-test.eth", provenance: "LIVE" as const, signingAddress: privateKeyToAccount(KEY).address };
  const ens = createEnsService({ parentName: "aura-test.eth", rpcUrl: "https://rpc.example.test", agentKeysJson: JSON.stringify({ liquidity: KEY }) }, async () => identity);
  const quote: SwapQuote = { quoteId: "test-quote", provenance: "LIVE", network: "hedera-testnet", provider: "saucerswap-v1", routeSummary: "Test-only route", actor: "0.0.2",
    tokenIn: "HBAR", tokenOut: INPUT.tokenOut, amountIn: INPUT.amountIn, expectedOut: "1000000", minOut: "990000", priceImpactBps: 42, feeAmount: "300000", feeUnit: "tinybar LP only",
    routeDigest: "f".repeat(64), createdAt: new Date(ANALYSIS_NOW).toISOString(), expiresAt: new Date(ANALYSIS_NOW + 30000).toISOString() };
  const quoteProvider = vi.fn(async () => quote);
  const saveQuote = vi.fn(async () => undefined);
  const services = vi.fn(() => ({ ens, web3: createWeb3Service({ quoteHedera: quoteProvider, saveQuote }) }));
  const fixture = stressFixture(); delete fixture.observations!.stress;
  const deps = { origin: () => "https://aura.test", session: async () => ({ address: OWNER }), limit: async () => true,
    store: async () => store, services, config: () => ({ HEDERA_AGENT_ACCOUNT_ID: "0.0.2", ENS_PARENT_NAME: "aura-test.eth" }), now: () => ANALYSIS_NOW, runCosts: async () => ({ hcsMessages: 0, hcsFeeTinybars: "0" }), fees: () => null,
    loadObservations: async () => fixture.observations ?? {} };
  return { rows, collection, store, quoteProvider, quote, saveQuote, deps, ens };
}

describe("persisted authenticated Web3 → six agents → ENS workflow", () => {
  it("preserves uncertain durable admission without duplicating provider work inline", async () => {
    const h = harness(), dispatch = vi.fn().mockRejectedValue(new Error("test-only workflow unavailable"));
    const handler = createTradeAnalysisHandlers({ ...h.deps, dispatch });
    const response = await handler.POST(http());
    expect(response.status).toBe(202);
    const state = TradeAnalysisStatusSchema.parse(await response.json());
    expect(state.status).toBe("RUNNING");
    expect(state.progress?.discovery?.status).toBe("WAITING");
    expect(h.quoteProvider).not.toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledOnce();
  });
  it("dispatches to durable workflow when available and returns 202 without inline execution", async () => {
    const h = harness(), dispatch = vi.fn().mockResolvedValue(undefined);
    const handler = createTradeAnalysisHandlers({ ...h.deps, dispatch });
    const response = await handler.POST(http());
    expect(response.status).toBe(202);
    const state = TradeAnalysisStatusSchema.parse(await response.json());
    expect(state.status).toBe("RUNNING");
    expect(dispatch).toHaveBeenCalledOnce();
    expect(dispatch.mock.calls[0][0]).toMatch(/^[a-f0-9]{64}$/);
    expect([...h.rows.values()][0].investigationState).toBe("INVESTIGATING");
    expect(h.quoteProvider).not.toHaveBeenCalled();
    // Retry with same terms attempts dispatch again, then checks stored state.
    const retry = await handler.POST(http());
    expect(retry.status).toBe(202);
    expect(dispatch).toHaveBeenCalledTimes(2);
    expect(h.rows.size).toBe(1);
  });
  it("stores and binds the real service quote and verified report, without authorizing a swap", async () => {
    const h = harness(), handlers = createTradeAnalysisHandlers(h.deps);
    const response = await handlers.POST(http());
    expect(response.status).toBe(200);
    const result = TradeAnalysisStatusSchema.parse(await response.json());
    expect(result.status).toBe("COMPLETED");
    expect(result.telemetry?.topology?.nodes).toContain("sign_reports");
    expect(result.progress?.commitment?.status).toBe("WAITING");
    expect(result.result?.analysis.completedStages).toHaveLength(7);
    expect(result.result?.analysis.liquidityReport.reasoning).toContain("42 bps");
    expect(result.result?.trade.quoteResult.status).toBe("AVAILABLE");
    expect(result.result?.trade.economicDecision).toBe("NOT_APPLICABLE");
    expect(result.result?.trade.executionAuthorized).toBe(false);
    expect(h.saveQuote).toHaveBeenCalledWith(h.quote);
    const proof = result.result!.analysis.liquidityIdentity;
    expect(proof?.status).toBe("VERIFIED");
    if (proof?.status !== "VERIFIED") throw new Error("Missing test signature");
    expect(proof.signedReport.report.investigationId).toBe(result.investigationId);
    expect(JSON.parse(proof.signedReport.report.summary).tradeQuote).toEqual(h.quote);
    expect(await h.ens.verifySignature(proof.signedReport, proof.signedReport.report.identitySnapshot)).toBe(true);
    expect(h.rows.get(result.investigationId)?.userAddress).toBe(OWNER);
    const persisted = await h.store.get(result.investigationId, OWNER);
    expect(persisted?.result).toEqual(result.result);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
  it("replays the stored result without fetching/signing again and rejects changed terms under the same key", async () => {
    const h = harness(), handlers = createTradeAnalysisHandlers(h.deps);
    const first = await (await handlers.POST(http())).json();
    expect(await (await handlers.POST(http())).json()).toEqual(first);
    expect(h.quoteProvider).toHaveBeenCalledOnce();
    expect((await handlers.POST(http({ ...INPUT, amountIn: "200000000" }))).status).toBe(409);
    expect(h.quoteProvider).toHaveBeenCalledOnce();
  });
  it("requires owner authentication and origin and rejects injected evidence before side effects", async () => {
    const h = harness();
    const anonymous = createTradeAnalysisHandlers({ ...h.deps, session: async () => null });
    expect((await anonymous.POST(http())).status).toBe(401);
    const handler = createTradeAnalysisHandlers(h.deps);
    expect((await handler.POST(http(INPUT, "https://evil.test"))).status).toBe(403);
    expect((await handler.POST(http({ ...INPUT, quote: h.quote }))).status).toBe(400);
    expect((await handler.POST(http({ ...INPUT, amountIn: "bad" }))).status).toBe(400);
    expect((await handler.POST(http({ ...INPUT, network: "mainnet" }))).status).toBe(400);
    expect(h.rows.size).toBe(0); expect(h.deps.services).not.toHaveBeenCalled();
  });
  it("loads results only for their signed-in owner", async () => {
    const h = harness(), handler = createTradeAnalysisHandlers(h.deps);
    const { investigationId } = await (await handler.POST(http())).json();
    const read = new Request(`https://aura.test/api/investigations/${investigationId}`);
    expect((await handler.GET(read, investigationId)).status).toBe(200);
    const other = createTradeAnalysisHandlers({ ...h.deps, session: async () => ({ address: `0x${"2".repeat(40)}` }) });
    expect((await other.GET(read, investigationId)).status).toBe(404);
  });
  it("requires a verified analysis fee for Hedera before any provider work, and passes the payment details", async () => {
    const h = harness(), fees = { recipientAccountId: "0.0.9", recipientEvm: `0x${"0".repeat(39)}9` as `0x${string}`, analysisFeeTinybars: 100_000_000n, swapFeeBps: 30 };
    const verifyFee = vi.fn(async () => { throw new FeePaymentError("MISSING"); });
    const unpaid = await createTradeAnalysisHandlers({ ...h.deps, fees: () => fees, verifyFee }).POST(http());
    expect(unpaid.status).toBe(402);
    expect(await unpaid.json()).toMatchObject({ code: "MISSING" });
    expect(h.quoteProvider).not.toHaveBeenCalled();
    verifyFee.mockResolvedValue(100_000_000n as never);
    const paidRequest = http(); paidRequest.headers.set("x-aura-fee-tx", `0x${"ab".repeat(32)}`);
    const paid = await createTradeAnalysisHandlers({ ...h.deps, fees: () => fees, verifyFee }).POST(paidRequest);
    expect(paid.status).toBe(200);
    expect(verifyFee).toHaveBeenLastCalledWith(expect.objectContaining({ txHash: `0x${"ab".repeat(32)}`, purpose: "ANALYSIS", minTinybars: 100_000_000n, payer: expect.stringMatching(/^0x/) }));
  });
  it("requires a verified swap fee only for a Hedera approval that allows execution", async () => {
    const h = harness();
    const done = await (await createTradeAnalysisHandlers(h.deps).POST(http())).json();
    // The test collection matches filters by equality, so drop the $exists guard it cannot evaluate.
    const collection = { ...h.collection, updateOne: (filter: Document, update: Document) => h.collection.updateOne(Object.fromEntries(Object.entries(filter).filter(([, value]) => !(value && typeof value === "object" && "$exists" in value))), update as never) };
    const fees = { recipientAccountId: "0.0.9", recipientEvm: `0x${"0".repeat(39)}9` as `0x${string}`, analysisFeeTinybars: 100_000_000n, swapFeeBps: 30 };
    const verifyFee = vi.fn(async () => { throw new FeePaymentError("MISSING"); }), dispatch = vi.fn(async () => undefined);
    const review = createReviewHandler({ origin: () => "https://aura.test", session: async () => ({ address: OWNER }), limit: async () => true, collection: async () => collection as never, dispatch, now: () => ANALYSIS_NOW, fees: () => fees, verifyFee });
    const post = (body: Document) => review(new Request(`https://aura.test/api/investigations/${done.investigationId}/review`, { method: "POST", headers: { origin: "https://aura.test" }, body: JSON.stringify(body) }), done.investigationId);
    const approve = { resultDigest: done.resultDigest, decision: "APPROVE", authorizeAudit: true, authorizeExecution: true };
    const unpaid = await post(approve);
    expect(unpaid.status).toBe(402);
    expect(dispatch).not.toHaveBeenCalled();
    expect([...h.rows.values()][0].review).toBeUndefined();
    verifyFee.mockResolvedValue(300_000n as never);
    const paid = await post({ ...approve, feeTx: `0x${"cd".repeat(32)}` });
    expect(paid.status).toBe(202);
    expect(verifyFee).toHaveBeenLastCalledWith(expect.objectContaining({ txHash: `0x${"cd".repeat(32)}`, purpose: "SWAP_FEE", investigationId: done.investigationId, minTinybars: swapFeeTinybars(INPUT.amountIn, 30) }));
    expect(dispatch).toHaveBeenCalledOnce();
    // A conflicting second review is refused before any payment is checked.
    verifyFee.mockClear();
    expect((await post({ ...approve, authorizeExecution: false })).status).toBe(409);
    expect(verifyFee).not.toHaveBeenCalled();
  });
  it("adds verified HCS fees to a completed result for its owner, and omits them if they cannot be read", async () => {
    const h = harness(), runCosts = vi.fn(async () => ({ hcsMessages: 2, hcsFeeTinybars: "1321930" }));
    const handler = createTradeAnalysisHandlers({ ...h.deps, runCosts });
    const { investigationId } = await (await handler.POST(http())).json();
    const read = new Request(`https://aura.test/api/investigations/${investigationId}`);
    expect((await (await handler.GET(read, investigationId)).json()).runCosts).toEqual({ hcsMessages: 2, hcsFeeTinybars: "1321930" });
    expect(runCosts).toHaveBeenCalledWith(investigationId);
    const failing = createTradeAnalysisHandlers({ ...h.deps, runCosts: async () => { throw new Error("db down"); } });
    const body = await (await failing.GET(read, investigationId)).json();
    expect(body.status).toBe("COMPLETED");
    expect(body.runCosts).toBeUndefined();
    runCosts.mockClear();
    const other = createTradeAnalysisHandlers({ ...h.deps, runCosts, session: async () => ({ address: `0x${"2".repeat(40)}` }) });
    expect((await other.GET(read, investigationId)).status).toBe(404);
    expect(runCosts).not.toHaveBeenCalled();
  });
  it("preserves unsupported USDC terms and finishes honest missing-evidence analysis", async () => {
    const h = harness(); h.quoteProvider.mockRejectedValue(Object.assign(new Error("private provider detail"), { code: "UNSUPPORTED" }));
    const handler = createTradeAnalysisHandlers({ ...h.deps, loadObservations: async () => ({}) });
    const result = await (await handler.POST(http({ ...INPUT, tokenOut: "0.0.429274", tokenSymbol: "USDC", amountIn: "100000000000" }))).json();
    expect(result.status).toBe("COMPLETED");
    expect(result.result.trade.request.tokenOut).toBe("0.0.429274");
    expect(result.result.trade.request.amountIn).toBe("100000000000");
    expect(result.result.trade.quoteResult).toMatchObject({ status: "UNAVAILABLE", code: "UNSUPPORTED" });
    expect(result.result.analysis.completedStages).toContain("human_review");
    expect(JSON.stringify(result)).not.toContain("private provider detail");
  });
  it("feeds the default volatility baseline forecast to the commitment step, and none when forecasting is disabled", async () => {
    const h = harness(), seen: unknown[] = [];
    const afterSpecialists = async (state: { learnedPrediction?: unknown }) => { seen.push(state.learnedPrediction); };
    await createTradeAnalysisHandlers({ ...h.deps, afterSpecialists }).POST(http());
    expect(seen[0]).toMatchObject({ modelId: "aura-volatility-baseline", target: "price-in-range" });
    const disabled = harness(), none: unknown[] = [];
    await createTradeAnalysisHandlers({ ...disabled.deps, marketPredictor: null, afterSpecialists: async state => { none.push(state.learnedPrediction); } }).POST(http());
    expect(none).toEqual([undefined]);
  });
  it("retains a valid quote when market/control providers fail and signs an honestly partial report", async () => {
    const h = harness();
    const handler = createTradeAnalysisHandlers({ ...h.deps, loadObservations: async () => { throw new Error("provider down"); } });
    const result = await (await handler.POST(http())).json();
    expect(result.result.analysis.liquidityReport.status).toBe("PARTIAL");
    expect(result.result.analysis.liquidityIdentity.status).toBe("VERIFIED");
    expect(result.result.analysis.policy.executionEligible).toBe(false);
  });
  it("withholds mismatched/expired quote evidence and never releases extra private graph fields", async () => {
    const h = harness(); h.quoteProvider.mockResolvedValue({ ...h.quote, actor: "0.0.999" });
    const handler = createTradeAnalysisHandlers({ ...h.deps, run: async (...args) => ({ ...await runInvestigation(...args), unreleasedForecast: { salt: "secret-canary" } }) });
    const result = await (await handler.POST(http())).json();
    expect(result.result.trade.quoteResult).toMatchObject({ status: "UNAVAILABLE", code: "INVALID_QUOTE" });
    expect(JSON.stringify(result)).not.toContain("secret-canary");
  });
  it("keeps the measured LLM usage on the stored result, without internal budget fields", async () => {
    const h = harness();
    const usageMetrics = { llmConfigured: true, model: "gpt-4o-mini", llmCalls: 3, promptTokens: 2400, completionTokens: 600, totalTokens: 3000, estimatedCostUsd: 0.00072, budgetExhausted: false };
    const handler = createTradeAnalysisHandlers({ ...h.deps, run: async (...args) => ({ ...await runInvestigation(...args), usageMetrics }) });
    const result = await (await handler.POST(http())).json();
    expect(result.result.analysis.usageMetrics).toEqual({ model: "gpt-4o-mini", llmCalls: 3, promptTokens: 2400, completionTokens: 600, totalTokens: 3000, estimatedCostUsd: 0.00072 });
  });
  it("stops before quote calls when request persistence fails", async () => {
    const h = harness(); h.collection.insertOne.mockRejectedValue(new Error("private database URI"));
    const response = await createTradeAnalysisHandlers(h.deps).POST(http());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("private database URI");
    expect(h.quoteProvider).not.toHaveBeenCalled();
  });
  it("returns RUNNING for a concurrent duplicate without issuing a second provider request", async () => {
    const h = harness();
    let release!: () => void;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    h.quoteProvider.mockImplementation(async () => { await barrier; return h.quote; });
    const handler = createTradeAnalysisHandlers(h.deps);
    const first = handler.POST(http());
    await vi.waitFor(() => expect(h.quoteProvider).toHaveBeenCalledOnce());
    const duplicate = await handler.POST(http());
    expect(duplicate.status).toBe(202);
    expect((await duplicate.json()).status).toBe("RUNNING");
    expect(h.quoteProvider).toHaveBeenCalledOnce();
    release(); expect((await first).status).toBe(200);
  });
  it("marks an interrupted read-only analysis as ERROR after its lease, without resubmitting", async () => {
    const h = harness(), handler = createTradeAnalysisHandlers(h.deps);
    const { investigationId } = await (await handler.POST(http())).json();
    const row = h.rows.get(investigationId)!;
    row.investigationState = "INVESTIGATING";
    row.leaseExpiresAt = new Date(ANALYSIS_NOW - 1).toISOString();
    delete row.result;
    const response = await handler.GET(new Request("https://aura.test"), investigationId);
    const status = await response.json();
    expect(status.status).toBe("ERROR");
    expect(status.result).toBeUndefined();
    expect(h.quoteProvider).toHaveBeenCalledOnce();
  });
});
