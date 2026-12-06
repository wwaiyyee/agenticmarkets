import "server-only";
import type { Collection, Document } from "mongodb";
import { COLLECTIONS, getCollection, type CollectionName } from "@/lib/mongodb";
import { ServiceUnavailableError } from "@/lib/errors";
import type { ServerConfig } from "@/lib/config";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { EvaluationResultSchema, PolicyDecisionSchema } from "@/shared/schemas";
import type { ApprovedTradeIntent, AuditReceipt, EvaluationResult, PolicyDecision, SwapQuote, TradeRequest, UnsignedTransaction } from "@/shared/types";
import type { Web3Service } from "@/shared/interfaces";
import { AGENT_LIMIT_DEFAULTS, loadAgentLaneLimits, type AgentLaneLimits } from "./agent-limits";
import { createCommitmentService, type CommitmentService, type PredictionRecord } from "./commitment";
import { decisionAuditFromRecord } from "./decision-audit";
import { createMongoAuditEventStore } from "./hedera/audit-store";
import { readHcsMessageProof } from "./hedera/mirror";
import { createHcsPublisher, type AuditEventRecord, type HcsPublisher } from "./hedera/publisher";
import { createSdkSubmitter } from "./hedera/submitter";
import { createMongoPredictionStore } from "./prediction-store";
import { createMongoQuoteStore, type StoredQuoteRecord } from "./quote-store";
import { createMongoDailyBudgetStore, type DailyBudgetRecord } from "./saucerswap/budget-store";
import { createSaucerSwapExecutor, createSdkSaucerSwapSigner, type SaucerSwapExecutor } from "./saucerswap/execute";
import { quoteSaucerSwap } from "./saucerswap/quote";
import { reconcileSaucerSwap, type SwapReservation } from "./saucerswap/receipt";
import { createMongoSwapReservationStore, type ExecutionReservationRecord } from "./saucerswap/reservation-store";
import { createUniswapUserLane, type UniswapUserLane } from "./uniswap/lane";
import { createMongoPreparedSwapStore, type PreparedSwapRecord } from "./uniswap/prepared-store";
import { quoteUniswap, type UniswapProviderQuote, type UniswapQuoteResult } from "./uniswap/quote";

type ReservationLookup = (intentId: string) => Promise<SwapReservation | null>;
type SaveQuote = (quote: SwapQuote, providerQuote?: UniswapProviderQuote) => Promise<void>;

/** Caller context for user-signed preparation: the wallet bound to the authenticated session. */
export type PrepareUserSwapOptions = { sessionAddress?: string };

/**
 * The shared Web3Service plus the session wallet that user-signed preparation needs. The extra
 * parameter is optional, so this stays assignable to Web3Service; without it preparation is BLOCKED.
 */
export type AuraWeb3Service = Omit<Web3Service, "prepareUserSwap"> & {
  prepareUserSwap(intent: ApprovedTradeIntent, options?: PrepareUserSwapOptions): Promise<UnsignedTransaction[]>;
};

export type ExecutionFlags = { executionEnabled: boolean; autonomousEnabled: boolean };

export class AuditPendingError extends Error {
  readonly code = "AUDIT_PENDING" as const;
  readonly eventId: string;
  constructor(eventId: string) {
    super("HCS audit event submitted; mirror verification is pending. Reconcile before relying on it.");
    this.name = "AuditPendingError";
    this.eventId = eventId;
  }
}

function notYet(method: string, reason = "its live lane is not configured"): never {
  throw new ServiceUnavailableError(`Web3Service.${method} is unavailable: ${reason}.`);
}

/**
 * Web3Service over independent lanes. Each lane is optional and fails closed with
 * ServiceUnavailableError when absent, so a missing credential never yields a synthetic result.
 */
export function createWeb3Service(deps: {
  /** HCS audit lanes (recordDecision, recordEvaluation). */
  publisher?: HcsPublisher;
  /** HCS prediction lanes (commitPrediction, revealPrediction). */
  commitments?: CommitmentService;
  /** Hedera quote lane; absent until a separate trading account is configured. */
  quoteHedera?: (request: TradeRequest) => Promise<SwapQuote>;
  /** Sepolia user lane; absent until UNISWAP_API_KEY is configured. */
  quoteSepolia?: (request: TradeRequest) => Promise<UniswapQuoteResult>;
  /** Server-side quote persistence. Guards load quotes from here, never from the client. */
  saveQuote?: SaveQuote;
  /** User-signed Uniswap preparation and Sepolia receipt verification. */
  userLane?: UniswapUserLane;
  /** Autonomous SaucerSwap execution on the separate trading account. */
  agentExecutor?: Pick<SaucerSwapExecutor, "execute">;
  /** Stored SaucerSwap reservation lookup for Hedera verification. */
  loadSwapReservation?: ReservationLookup;
  /** Why the HCS lanes are absent, when configured but invalid (never includes secret values). */
  hcsUnavailableReason?: string;
}): AuraWeb3Service {
  const noHcs = deps.hcsUnavailableReason ?? "HCS is not configured";
  async function anchor(eventId: string, publish: () => ReturnType<HcsPublisher["publish"]>): Promise<AuditReceipt> {
    const result = await publish();
    if (result.status === "PENDING") throw new AuditPendingError(eventId);
    return result.receipt;
  }

  return {
    async commitPrediction(prediction) {
      return deps.commitments ? deps.commitments.commitPrediction(prediction) : notYet("commitPrediction", noHcs);
    },
    async revealPrediction(predictionId) {
      return deps.commitments ? deps.commitments.revealPrediction(predictionId) : notYet("revealPrediction", noHcs);
    },

    async recordDecision(input: PolicyDecision) {
      const publisher = deps.publisher;
      if (!publisher) return notYet("recordDecision", noHcs);
      const decision = PolicyDecisionSchema.parse(input);
      if (decision.provenance !== "LIVE") throw new ServiceUnavailableError("Only LIVE policy decisions are anchored.");
      const eventId = `decision-finalized:${decision.investigationId}`;
      return anchor(eventId, () => publisher.publish({
        eventType: "DECISION_FINALIZED", eventId, investigationId: decision.investigationId,
        digest: sha256Hex(canonicalizeJson(decision)),
      }));
    },

    async recordEvaluation(input: EvaluationResult) {
      const publisher = deps.publisher;
      if (!publisher) return notYet("recordEvaluation", noHcs);
      const result = EvaluationResultSchema.parse(input);
      if (result.provenance !== "LIVE") throw new ServiceUnavailableError("Only LIVE evaluations are anchored.");
      const eventType = result.status === "EXPIRED_UNREVEALED" ? "EXPIRED_UNREVEALED" : "OUTCOME_EVALUATED";
      const eventId = `${eventType === "EXPIRED_UNREVEALED" ? "expired-unrevealed" : "outcome-evaluated"}:${result.predictionId}`;
      return anchor(eventId, () => publisher.publish({
        eventType, eventId, predictionId: result.predictionId, digest: sha256Hex(canonicalizeJson(result)),
        refs: [`prediction-committed:${result.predictionId}`],
      }));
    },

    async getQuote(request) {
      // A Sepolia quote is only executable with its stored provider quote, so it is returned only once saved.
      if (request.network === "ethereum-sepolia" && deps.quoteSepolia && deps.saveQuote) {
        const { quote, providerQuote } = await deps.quoteSepolia(request);
        await deps.saveQuote(quote, providerQuote);
        return quote;
      }
      if (request.network === "hedera-testnet" && deps.quoteHedera) {
        const quote = await deps.quoteHedera(request);
        if (deps.saveQuote) await deps.saveQuote(quote);
        return quote;
      }
      return notYet("getQuote", `no ${request.network} quote lane is configured`);
    },

    async prepareUserSwap(intent: ApprovedTradeIntent, options?: PrepareUserSwapOptions) {
      if (!deps.userLane) return notYet("prepareUserSwap", "the Uniswap user lane is not configured");
      return deps.userLane.prepare(intent, options?.sessionAddress);
    },

    async executeAgentSwap(intent) {
      if (!deps.agentExecutor) return notYet("executeAgentSwap", "the autonomous SaucerSwap lane is not configured");
      return deps.agentExecutor.execute(intent);
    },

    async verifyTransaction(network, txId, intentId) {
      if (network === "ethereum-sepolia") {
        if (!deps.userLane) return notYet("verifyTransaction", "the Uniswap user lane is not configured");
        return deps.userLane.verify(txId, intentId);
      }
      if (network !== "hedera-testnet" || !deps.loadSwapReservation) return notYet("verifyTransaction", `no ${network} verification lane is configured`);
      const saved = await deps.loadSwapReservation(intentId);
      if (!saved || saved.transactionId !== txId || saved.intent.intentId !== intentId) {
        throw new ServiceUnavailableError("No matching stored swap reservation");
      }
      return reconcileSaucerSwap(saved);
    },
  };
}

type CollectionSource = <T extends Document>(name: CollectionName) => Collection<T>;

/**
 * A collection handle that connects on first use, so the service can be built synchronously
 * (for the service registry) without opening MongoDB at import time. Web3 stores use only
 * findOne, insertOne and updateOne; anything else is deliberately absent.
 */
export function lazyCollection<T extends Document>(resolve: () => Promise<Collection<T>>): Collection<T> {
  let pending: Promise<Collection<T>> | undefined;
  const get = () => (pending ??= resolve().catch(error => { pending = undefined; throw error; }));
  const forward = (method: "findOne" | "insertOne" | "updateOne") => async (...args: unknown[]) => {
    const collection = await get();
    return (collection[method] as (...a: unknown[]) => Promise<unknown>).apply(collection, args);
  };
  return { findOne: forward("findOne"), insertOne: forward("insertOne"), updateOne: forward("updateOne") } as unknown as Collection<T>;
}

const mongoCollections: CollectionSource = name => lazyCollection(() => getCollection(name));

function unavailableExecutor(reason: string): Pick<SaucerSwapExecutor, "execute"> {
  return { execute: async () => notYet("executeAgentSwap", reason) };
}

/**
 * Wire every live lane that has its configuration. All persistence uses the shared MongoDB
 * collections; flags are read on each call and default to off.
 */
export function createLiveWeb3Service(params: {
  /** HCS audit payer (HEDERA_ACCOUNT_ID / HEDERA_PRIVATE_KEY) and topic. */
  hcs?: { payerAccountId: string; privateKey: string; topicId: string };
  /** Separate project trading account (HEDERA_AGENT_ACCOUNT_ID); never the audit payer. */
  tradingAccountId?: string;
  /** HEDERA_AGENT_PRIVATE_KEY; enables autonomous execution together with tradingAccountId. */
  tradingPrivateKey?: string;
  /** Server-only Trading API key (UNISWAP_API_KEY); enables Sepolia quotes and preparation. */
  uniswapApiKey?: string;
  /** SEPOLIA_RPC_URL; enables Sepolia receipt verification. */
  sepoliaRpcUrl?: string;
  /** ENABLE_TESTNET_EXECUTION / ENABLE_AUTONOMOUS_EXECUTION, read per call. Default: both off. */
  flags?: () => ExecutionFlags;
  /** Autonomous lane limits, or the configuration error that disables the lane. */
  limits?: AgentLaneLimits | Error;
  collections?: CollectionSource;
}): AuraWeb3Service {
  const collections = params.collections ?? mongoCollections;
  const flags = params.flags ?? (() => ({ executionEnabled: false, autonomousEnabled: false }));
  const auditEvents = collections<AuditEventRecord>(COLLECTIONS.auditEvents);
  const quoteStore = createMongoQuoteStore(collections<StoredQuoteRecord>(COLLECTIONS.quotes));
  const executions = COLLECTIONS.executions;
  const reservations = createMongoSwapReservationStore(collections<ExecutionReservationRecord>(executions));
  const auditStore = createMongoAuditEventStore(auditEvents);
  const loadDecisionAudit = async (eventId: string) => decisionAuditFromRecord(await auditStore.get(eventId));

  // The trading account must never be the audit payer: if it is, the trading lanes stay closed.
  const sharedPayer = Boolean(params.hcs && params.tradingAccountId === params.hcs.payerAccountId);
  const tradingAccountId = sharedPayer ? undefined : params.tradingAccountId;

  let publisher: HcsPublisher | undefined;
  let commitments: CommitmentService | undefined;
  let hcsUnavailableReason: string | undefined;
  if (params.hcs) {
    try {
      publisher = createHcsPublisher({
        topicId: params.hcs.topicId, store: auditStore, readProof: readHcsMessageProof,
        submitter: createSdkSubmitter({ payerAccountId: params.hcs.payerAccountId, privateKey: params.hcs.privateKey }),
      });
      commitments = createCommitmentService({
        store: createMongoPredictionStore(collections<PredictionRecord>(COLLECTIONS.predictions)), publisher, readProof: readHcsMessageProof,
      });
    } catch (error) {
      // Submitter errors name the problem only; they never echo the key.
      hcsUnavailableReason = `HCS configuration is invalid (${error instanceof Error ? error.message : "unknown error"})`;
    }
  }

  const uniswapApiKey = params.uniswapApiKey;
  const userLane = uniswapApiKey || params.sepoliaRpcUrl ? createUniswapUserLane({
    apiKey: uniswapApiKey, rpcUrl: params.sepoliaRpcUrl, executionEnabled: () => flags().executionEnabled,
    loadQuote: quoteStore.load, loadDecisionAudit,
    prepared: createMongoPreparedSwapStore(collections<PreparedSwapRecord>(executions)),
  }) : undefined;

  let agentExecutor: Pick<SaucerSwapExecutor, "execute"> | undefined;
  if (sharedPayer) {
    agentExecutor = unavailableExecutor("the trading account must be separate from the HCS audit payer");
  } else if (tradingAccountId && params.tradingPrivateKey) {
    const limits = params.limits ?? AGENT_LIMIT_DEFAULTS;
    if (limits instanceof Error) {
      agentExecutor = unavailableExecutor(`autonomous limits are invalid (${limits.message})`);
    } else {
      try {
        agentExecutor = createSaucerSwapExecutor({
          tradingAccountId, limits, flags,
          loadQuote: async quoteId => (await quoteStore.load(quoteId))?.quote ?? null,
          loadDecisionAudit, reservations,
          budget: createMongoDailyBudgetStore(collections<DailyBudgetRecord>(executions)),
          signer: createSdkSaucerSwapSigner({ tradingAccountId, privateKey: params.tradingPrivateKey }),
        });
      } catch (error) {
        agentExecutor = unavailableExecutor(error instanceof Error ? error.message : "signer configuration is invalid");
      }
    }
  }

  return createWeb3Service({
    publisher, commitments, userLane, agentExecutor, hcsUnavailableReason,
    quoteHedera: tradingAccountId ? request => quoteSaucerSwap(request, { actor: tradingAccountId }) : undefined,
    quoteSepolia: uniswapApiKey ? request => quoteUniswap(request, { apiKey: uniswapApiKey }) : undefined,
    saveQuote: async (quote, providerQuote) => quoteStore.save(quote, providerQuote),
    loadSwapReservation: intentId => reservations.load(intentId),
  });
}

/**
 * Synchronous initializer for the service registry: maps validated server configuration to
 * live lanes. Without MONGODB_URI no lane is wired, because every lane needs durable storage.
 * WY wires it as `createServiceRegistry({ web3: createConfiguredWeb3Service(config) })`.
 */
export function createConfiguredWeb3Service(
  config: ServerConfig,
  env: Record<string, string | undefined> = process.env,
  options: { flags?: () => ExecutionFlags; collections?: CollectionSource } = {},
): AuraWeb3Service {
  if (!config.MONGODB_URI && !options.collections) return createWeb3Service({});
  let limits: AgentLaneLimits | Error;
  try {
    limits = loadAgentLaneLimits(env);
  } catch (error) {
    limits = error instanceof Error ? error : new Error("invalid limits");
  }
  const hcs = config.HEDERA_ACCOUNT_ID && config.HEDERA_PRIVATE_KEY && config.HEDERA_TOPIC_ID
    ? { payerAccountId: config.HEDERA_ACCOUNT_ID, privateKey: config.HEDERA_PRIVATE_KEY, topicId: config.HEDERA_TOPIC_ID }
    : undefined;
  return createLiveWeb3Service({
    hcs, limits,
    tradingAccountId: config.HEDERA_AGENT_ACCOUNT_ID, tradingPrivateKey: config.HEDERA_AGENT_PRIVATE_KEY,
    uniswapApiKey: config.UNISWAP_API_KEY, sepoliaRpcUrl: config.SEPOLIA_RPC_URL,
    flags: options.flags ?? (() => ({ executionEnabled: config.ENABLE_TESTNET_EXECUTION, autonomousEnabled: config.ENABLE_AUTONOMOUS_EXECUTION })),
    collections: options.collections,
  });
}
