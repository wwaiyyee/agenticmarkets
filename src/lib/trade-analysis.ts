import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAuthHandlers } from "./auth";
import { loadServerConfig } from "./config";
import { createServiceRegistry } from "./services";
import { COLLECTIONS, getCollection } from "./mongodb";
import { mongoRateLimiter } from "./rate-limit";
import { createTradeAnalysisStore, type TradeAnalysisRecord, type TradeAnalysisStore } from "./trade-analysis-store";
import { StoredTradeResultSchema, TradeAnalysisInputSchema, TradeAnalysisStatusSchema, type RunCosts, type TradeAnalysisMeta } from "./trade-analysis-schema";
import { loadRunCosts } from "./run-costs";
import { FeePaymentError, loadFeeSettings, verifyFeePayment, type FeeSettings } from "./service-fees";
import { AnalysisResultSchema } from "./analysis-result-schema";
import { EvmAddressSchema, TradeRequestSchema } from "@/shared/schemas";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { bounded, runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { loadLiveObservations } from "@/modules/ai/live-observations";
import { bindTradeQuote } from "@/modules/ai/trade-quote";
import { validateObservations } from "@/modules/ai/evidence";
import { InvestigationTelemetrySchema, type InvestigationTelemetry } from "./investigation-telemetry";
import type { ProgressReporter } from "./investigation-progress";
import { commitMarketForecast, investigationForecastDeps, marketSigningKey, type ForecastOutcome } from "./forecast-commitment";
import type { InvestigationState } from "@/modules/ai/agents/types";
import type { MarketPredictor } from "@/modules/ai/models/pretrained-market";
import { createVolatilityBaselinePredictor } from "@/modules/ai/models/volatility-baseline";

/** Optional paid service (WEB-07) is not enabled; when it is, the fee-benefit comparison must PASS again. */
const SERVICE_FEE_CHARGED = false;

type Deps = {
  origin?: () => string | undefined;
  session?: (request: Request) => Promise<{ address: string } | null>;
  limit?: (address: string) => Promise<boolean>;
  store?: () => Promise<TradeAnalysisStore>;
  services?: () => Pick<ReturnType<typeof createServiceRegistry>, "web3" | "ens">;
  config?: () => Pick<ReturnType<typeof loadServerConfig>, "HEDERA_AGENT_ACCOUNT_ID" | "ENS_PARENT_NAME"> & Partial<Pick<ReturnType<typeof loadServerConfig>, "ENS_AGENT_KEYS_JSON" | "PREDICTION_WINDOW_SECONDS">>;
  /** Forecast sign → private persist → HCS commit → verify → schedule. Defaults to the MongoDB-backed market forecast. */
  afterSpecialists?: (state: InvestigationState) => Promise<ForecastOutcome | void>;
  /** Market forecaster. Defaults to the deterministic volatility baseline over PREDICTION_WINDOW_SECONDS; null disables forecasting. */
  marketPredictor?: MarketPredictor | null;
  loadObservations?: typeof loadLiveObservations;
  /** Verified HCS fees for a run; defaults to the audit-event store. A failure only omits the costs. */
  runCosts?: (investigationId: string) => Promise<RunCosts>;
  /** Service fee schedule; null when fees are off. Defaults to ENABLE_SERVICE_FEES config. */
  fees?: () => FeeSettings | null;
  verifyFee?: typeof verifyFeePayment;
  run?: typeof runInvestigation;
  now?: () => number;
  dispatch?: (investigationId: string) => Promise<void>;
  onProgress?: ProgressReporter;
  onTelemetry?: (value: InvestigationTelemetry, appendEvent?: boolean) => Promise<void>;
};
const reasons = {
  UNSUPPORTED: "The current Web3 adapter does not support this exact pair. Your requested destination and amount were kept unchanged.",
  UNAVAILABLE: "The quote provider or durable quote storage is unavailable. No output or zero fee was assumed.",
  NO_LIQUIDITY: "The provider could not establish a nonzero route for this request.",
  INCONSISTENT: "Provider quote and independent route checks disagree; quote withheld.",
  INVALID_QUOTE: "The returned quote is expired or does not match the server request, actor or evidence binding.",
} as const;
function quoteFailure(error: unknown): Extract<TradeAnalysisMeta["quoteResult"], { status: "UNAVAILABLE" }> {
  const raw = typeof error === "object" && error !== null && "code" in error ? error.code : null;
  const code = typeof raw === "string" && Object.hasOwn(reasons, raw) ? raw as keyof typeof reasons : "UNAVAILABLE";
  return { status: "UNAVAILABLE", code, reason: reasons[code] };
}
function project(record: TradeAnalysisRecord, runCosts?: RunCosts) {
  return TradeAnalysisStatusSchema.parse({ investigationId: record.investigationId,
    status: record.investigationState === "COMPLETED" ? "COMPLETED" : record.investigationState === "ERROR" ? "ERROR" : "RUNNING",
    ...(record.result ? { result: record.result, resultDigest: sha256Hex(canonicalizeJson(record.result)) } : {}), ...(record.error ? { error: record.error } : {}),
    ...(record.progress ? { progress: record.progress } : {}), ...(record.telemetry ? { telemetry: record.telemetry } : {}), ...(record.review ? { review: record.review } : {}), ...(record.continuation ? { continuation: record.continuation } : {}), ...(runCosts ? { runCosts } : {}) });
}

/** Internal read-only worker. Its caller owns session authorization and durable request reservation. */
export async function analyzeStoredTrade(record: TradeAnalysisRecord, deps: Deps = {}) {
  const now = deps.now ?? Date.now;
  const { input, request, investigationId: id, userAddress: owner } = record;
  if (record.inputHash !== sha256Hex(canonicalizeJson(input)) || request.investigationId !== id ||
      request.userAddress.toLowerCase() !== owner || request.network !== input.network || request.tokenOut !== input.tokenOut ||
      request.amountIn !== input.amountIn || request.slippageBps !== input.slippageBps || request.createdAt !== record.createdAt ||
      request.tokenIn !== (input.network === "hedera-testnet" ? "HBAR" : "0x0000000000000000000000000000000000000000")) {
    throw new Error("Stored trade request binding mismatch");
  }
  const services = (deps.services ?? createServiceRegistry)();
  const config = (deps.config ?? loadServerConfig)();
  const progress: ProgressReporter = async (stage, value) => { await deps.onProgress?.(stage, value); };
  const report = (stage: Parameters<ProgressReporter>[0], status: Parameters<ProgressReporter>[1]["status"], detail: string) => progress(stage, { status, detail, updatedAt: new Date(now()).toISOString() });
  await report("discovery", "RUNNING", "Resolving configured ENS agent identities.");
  const roster = await bounded(() => services.ens.discoverAgents(), 10000).catch(() => []);
  await report("discovery", roster.length === 6 ? "SUCCEEDED" : "PARTIAL", `${roster.length} of 6 configured identities resolved.`);
  const actor = input.network === "hedera-testnet" ? config.HEDERA_AGENT_ACCOUNT_ID : owner;
  let quoteResult: TradeAnalysisMeta["quoteResult"];
  await report("quote", "RUNNING", "Fetching and binding the provider quote to your exact trade terms.");
  try {
    const quote = await bounded(() => services.web3.getQuote(request), 20000);
    try { bindTradeQuote(quote, request, actor ?? "", now()); }
    catch { throw Object.assign(new Error("Invalid quote binding"), { code: "INVALID_QUOTE" }); }
    quoteResult = { status: "AVAILABLE", quote };
  } catch (error) { quoteResult = quoteFailure(error); }
  await report("quote", quoteResult.status === "AVAILABLE" ? "SUCCEEDED" : "FAILED", quoteResult.status === "AVAILABLE" ? "Provider quote stored and bound to this investigation." : quoteResult.reason);
  const chainId = input.network === "hedera-testnet" ? 296 : 11155111;
  let topology: InvestigationTelemetry["topology"];
  const analysis = await (deps.run ?? runInvestigation)(input.tokenSymbol, input.tokenOut, chainId, {
    investigationId: id,
    now,
    onProgress: progress,
    agentIdentities: roster,
    onTopology: async value => { topology = value; await deps.onTelemetry?.({ topology: value }); },
    onEvent: async event => { await deps.onTelemetry?.({ events: [event] }, true); },
    onReports: async updates => {
      const reports: NonNullable<InvestigationTelemetry["reports"]> = {};
      for (const role of ["market", "security", "liquidity", "redteam", "simulation", "decision"] as const) {
        if (updates[`${role}Report`]) reports[role] = updates[`${role}Report`];
      }
      await deps.onTelemetry?.(InvestigationTelemetrySchema.parse({ reports }));
    },
    liquidityIdentity: { service: services.ens, parentName: config.ENS_PARENT_NAME },
    reportIdentity: { service: services.ens, parentName: config.ENS_PARENT_NAME },
    ...(deps.marketPredictor === null ? {} : { marketPredictor: deps.marketPredictor ?? createVolatilityBaselinePredictor({ horizonSeconds: config.PREDICTION_WINDOW_SECONDS ?? 1800, now }) }),
    afterSpecialists: deps.afterSpecialists ?? (state => commitMarketForecast(state, {
      ...investigationForecastDeps(id, owner), investigationId: id, network: input.network, now,
      marketSigningKey: marketSigningKey(config.ENS_AGENT_KEYS_JSON), web3: services.web3,
      reportEvaluation: async outcome => report("evaluation", outcome.status, outcome.detail),
    })),
    loadObservations: async (query, signal) => {
      let facts = {};
      await report("sources", "RUNNING", "Reading network-bound market, security and liquidity providers.");
      try { facts = validateObservations(await (deps.loadObservations ?? loadLiveObservations)(query, signal), query, now()); } catch { /* A provider outage cannot erase a valid independent quote. */ }
      await report("sources", Object.keys(facts).length ? "SUCCEEDED" : "PARTIAL", `${Object.keys(facts).length} validated provider observations collected. Missing facts remain unknown.`);
      if (quoteResult.status === "AVAILABLE") {
        try { return { ...facts, quote: bindTradeQuote(quoteResult.quote, request, actor ?? "", now()) }; }
        catch { quoteResult = { status: "UNAVAILABLE", code: "INVALID_QUOTE", reason: reasons.INVALID_QUOTE }; }
      }
      return facts;
    },
  });
  const telemetry = InvestigationTelemetrySchema.parse({ topology, events: analysis.events ?? [], agentMessages: analysis.agentMessages ?? [],
    redTeamChallenges: analysis.redTeamChallenges ?? [], reportVersions: analysis.reportVersions ?? [], reinvestigationRound: analysis.reinvestigationRound ?? 0 });
  await deps.onTelemetry?.(telemetry);
  const result = StoredTradeResultSchema.parse({
    telemetry,
    analysis: AnalysisResultSchema.parse({ ...analysis, chartHistory: analysis.priceHistory ?? [],
      instrument: { name: input.tokenSymbol, tokenId: input.tokenOut, network: input.network === "hedera-testnet" ? "Hedera Testnet" : "Ethereum Sepolia",
        note: "Requested destination label; token identifier and provider evidence are authoritative. Native-input quote preview only. No swap or service payment was submitted." } }),
    trade: { investigationId: id, request, roster, quoteResult, economicDecision: SERVICE_FEE_CHARGED ? "FAIL" : "NOT_APPLICABLE", executionAuthorized: false,
      economicReasons: SERVICE_FEE_CHARGED
        ? ["A matched standard/optimized comparison and complete measured per-run operating costs are not recorded."]
        : ["No AURA service fee is charged, so there is no fee for the route to beat. Risk policy, signed reports, the committed forecast, quote binding and the transaction guard still decide execution."] },
  });
  return result;
}

/** Read-only trade workflow: session → persisted request → stored quote → graph → ENS → persisted result. */
export function createTradeAnalysisHandlers(deps: Deps = {}) {
  const now = deps.now ?? Date.now;
  const session = deps.session ?? (request => createAuthHandlers().getSessionFromRequest(request));
  const getStore = deps.store ?? (async () => createTradeAnalysisStore(await getCollection(COLLECTIONS.investigations)));
  const respond = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
  return {
    async POST(http: Request) {
      let store: TradeAnalysisStore | undefined, id: string | undefined, owner: string | undefined, claimed = false;
      try {
        const origin = (deps.origin ?? (() => loadServerConfig().APP_ORIGIN))();
        if (!origin) return respond({ error: "Application origin is not configured." }, 503);
        if (http.headers.get("origin") !== origin) return respond({ error: "Origin mismatch." }, 403);
        const signedIn = await session(http);
        if (!signedIn) return respond({ error: "Sign in with your wallet before investigating a trade." }, 401);
        owner = EvmAddressSchema.parse(signedIn.address).toLowerCase();
        const key = z.string().uuid().safeParse(http.headers.get("idempotency-key"));
        if (!key.success) return respond({ error: "A valid Idempotency-Key UUID is required." }, 400);
        if (Number(http.headers.get("content-length") ?? 0) > 2048) return respond({ error: "Request too large." }, 413);
        const text = await http.text();
        if (text.length > 2048) return respond({ error: "Request too large." }, 413);
        let raw: unknown;
        try { raw = JSON.parse(text); } catch { return respond({ error: "Invalid JSON." }, 400); }
        const parsed = TradeAnalysisInputSchema.safeParse(raw);
        if (!parsed.success) return respond({ error: "Enter a valid testnet destination, exact positive raw amount and slippage." }, 400);
        const input = parsed.data;
        id = sha256Hex(canonicalizeJson({ domain: "trade-analysis/v1", owner, key: key.data }));
        const createdAt = new Date(now()).toISOString(), inputHash = sha256Hex(canonicalizeJson(input));
        const request = TradeRequestSchema.parse({ investigationId: id, userAddress: owner, network: input.network,
          executionMode: input.network === "hedera-testnet" ? "AGENT_AUTONOMOUS" : "USER_SIGNED",
          tokenIn: input.network === "hedera-testnet" ? "HBAR" : "0x0000000000000000000000000000000000000000",
          tokenOut: input.tokenOut, amountIn: input.amountIn, slippageBps: input.slippageBps, createdAt, schemaVersion: "1.0.0" });
        const allowed = await (deps.limit ?? (async address => (await mongoRateLimiter.consume(`trade-analysis:${address}`, 5, 60000, new Date(now()))).allowed))(owner);
        if (!allowed) return respond({ error: "Investigation rate limit reached." }, 429);
        // Hedera analyses are paid: the wallet's fee transfer must verify on chain before any provider work.
        const fees = (deps.fees ?? (() => loadFeeSettings()))();
        if (fees && input.network === "hedera-testnet") {
          try {
            await (deps.verifyFee ?? verifyFeePayment)({ txHash: http.headers.get("x-aura-fee-tx"), payer: owner, purpose: "ANALYSIS", investigationId: id, minTinybars: fees.analysisFeeTinybars, settings: fees });
          } catch (error) {
            if (error instanceof FeePaymentError) return respond({ error: error.message, code: error.code, investigationId: id }, 402);
            throw error;
          }
        }
        store = await getStore();
        const reservation = await store.claim({ kind: "READ_ONLY_TRADE_ANALYSIS_V1", investigationId: id, userAddress: owner,
          network: input.network, createdAt, request, input, inputHash, investigationState: "INVESTIGATING", executionState: "NOT_REQUESTED",
          predictionState: "PRIVATE_PENDING", leaseExpiresAt: new Date(now() + 180000).toISOString() });
        if (reservation.record.inputHash !== inputHash) return respond({ error: "Idempotency key was already used for different trade terms." }, 409);
        if (!reservation.claimed) {
          if (reservation.record.investigationState === "INVESTIGATING" && deps.dispatch) {
            try { await deps.dispatch(id); } catch { /* Workflow unavailable; inline retry follows. */ }
          }
          return respond(project(reservation.record), reservation.record.investigationState === "INVESTIGATING" ? 202 : 200);
        }
        if (deps.dispatch) {
          try {
            // An uncertain enqueue is recoverable with the same request/hook key;
            // do not mark a possibly admitted workflow failed or run it inline.
            await deps.dispatch(id);
            return respond({ investigationId: id, status: "RUNNING" }, 202);
          } catch {
            await store.progress?.(id, owner, "discovery", { status: "WAITING", updatedAt: new Date(now()).toISOString(), detail: "Durable admission is unavailable or uncertain. Retry the same request to reconcile; no inline duplicate was launched." });
            return respond(project((await store.get(id, owner)) ?? reservation.record), 202);
          }
        }
        claimed = true;
        const result = await analyzeStoredTrade(reservation.record, { ...deps, onTelemetry: async (value, append) => { await store!.telemetry?.(id!, owner!, value, append); await deps.onTelemetry?.(value, append); }, onProgress: async (stage, value) => {
          await store!.progress?.(id!, owner!, stage, value);
          await deps.onProgress?.(stage, value);
        } });
        const persistedResult = JSON.parse(JSON.stringify(result));
        await store.complete(id, owner, persistedResult);
        const completed = await store.get(id, owner);
        if (!completed) throw new Error("Completed investigation unavailable");
        return respond(project(completed));
      } catch {
        if (claimed && store && id && owner) await store.fail(id, owner).catch(() => undefined);
        return respond({ error: "Trade analysis unavailable. No transaction was submitted.", ...(id ? { investigationId: id } : {}) }, 503);
      }
    },
    async GET(http: Request, id: string) {
      try {
        const signedIn = await session(http);
        if (!signedIn) return respond({ error: "Signed login required." }, 401);
        if (!/^[a-f0-9]{64}$/.test(id)) return respond({ error: "Invalid investigation ID." }, 400);
        const owner = EvmAddressSchema.parse(signedIn.address).toLowerCase();
        const record = await (await getStore()).get(id, owner);
        if (!record) return respond({ error: "Investigation not found." }, 404);
        const runCosts = record.investigationState === "COMPLETED" ? await (deps.runCosts ?? loadRunCosts)(id).catch(() => undefined) : undefined;
        return respond(project(record, runCosts));
      } catch { return respond({ error: "Investigation unavailable." }, 503); }
    },
  };
}
