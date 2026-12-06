import "server-only";
import type { Collection } from "mongodb";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { createMongoSwapReservationStore, type ExecutionReservationRecord } from "./saucerswap/reservation-store";
import { ServiceUnavailableError } from "@/lib/errors";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { EvaluationResultSchema, PolicyDecisionSchema } from "@/shared/schemas";
import type { AuditReceipt, EvaluationResult, PolicyDecision, SwapQuote, TradeRequest } from "@/shared/types";
import type { Web3Service } from "@/shared/interfaces";
import { createCommitmentService, type CommitmentService, type PredictionRecord } from "./commitment";
import { createMongoAuditEventStore } from "./hedera/audit-store";
import { readHcsMessageProof } from "./hedera/mirror";
import { createHcsPublisher, type AuditEventRecord, type HcsPublisher } from "./hedera/publisher";
import { createSdkSubmitter } from "./hedera/submitter";
import { createMongoPredictionStore } from "./prediction-store";
import { quoteSaucerSwap } from "./saucerswap/quote";
import { createMongoQuoteStore, type StoredQuoteRecord } from "./quote-store";
import { quoteUniswap, type UniswapProviderQuote, type UniswapQuoteResult } from "./uniswap/quote";

import { reconcileSaucerSwap, type SwapReservation } from "./saucerswap/receipt";

type ReservationLookup = (intentId: string) => Promise<SwapReservation | null>;
type SaveQuote = (quote: SwapQuote, providerQuote?: UniswapProviderQuote) => Promise<void>;

export class AuditPendingError extends Error {
  readonly code = "AUDIT_PENDING" as const;
  readonly eventId: string;
  constructor(eventId: string) {
    super("HCS audit event submitted; mirror verification is pending. Reconcile before relying on it.");
    this.name = "AuditPendingError";
    this.eventId = eventId;
  }
}

function notYet(method: string): never {
  throw new ServiceUnavailableError(`Web3Service.${method} is unavailable until its live lane is implemented and verified.`);
}

/** Web3Service with live HCS audit lanes. Quote and swap lanes fail closed until built. */
export function createWeb3Service(deps: {
  loadSwapReservation?: ReservationLookup;
  publisher: HcsPublisher;
  commitments: CommitmentService;
  /** Hedera quote lane; absent until a separate trading account is configured. */
  quoteHedera?: (request: TradeRequest) => Promise<SwapQuote>;
  /** Sepolia user lane; absent until UNISWAP_API_KEY is configured. */
  quoteSepolia?: (request: TradeRequest) => Promise<UniswapQuoteResult>;
  /** Server-side quote persistence. Guards load quotes from here, never from the client. */
  saveQuote?: SaveQuote;
}): Web3Service {
  async function anchor(eventId: string, publish: () => ReturnType<HcsPublisher["publish"]>): Promise<AuditReceipt> {
    const result = await publish();
    if (result.status === "PENDING") throw new AuditPendingError(eventId);
    return result.receipt;
  }

  return {
    commitPrediction: prediction => deps.commitments.commitPrediction(prediction),
    revealPrediction: predictionId => deps.commitments.revealPrediction(predictionId),

    async recordDecision(input: PolicyDecision) {
      const decision = PolicyDecisionSchema.parse(input);
      if (decision.provenance !== "LIVE") throw new ServiceUnavailableError("Only LIVE policy decisions are anchored.");
      const eventId = `decision-finalized:${decision.investigationId}`;
      return anchor(eventId, () => deps.publisher.publish({
        eventType: "DECISION_FINALIZED", eventId, investigationId: decision.investigationId,
        digest: sha256Hex(canonicalizeJson(decision)),
      }));
    },

    async recordEvaluation(input: EvaluationResult) {
      const result = EvaluationResultSchema.parse(input);
      if (result.provenance !== "LIVE") throw new ServiceUnavailableError("Only LIVE evaluations are anchored.");
      const eventType = result.status === "EXPIRED_UNREVEALED" ? "EXPIRED_UNREVEALED" : "OUTCOME_EVALUATED";
      const eventId = `${eventType === "EXPIRED_UNREVEALED" ? "expired-unrevealed" : "outcome-evaluated"}:${result.predictionId}`;
      return anchor(eventId, () => deps.publisher.publish({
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
      return notYet("getQuote");
    },
    async prepareUserSwap() { return notYet("prepareUserSwap"); },
    async executeAgentSwap() { return notYet("executeAgentSwap"); },
    async verifyTransaction(network, txId, intentId) {
      if (network !== "hedera-testnet" || !deps.loadSwapReservation) return notYet("verifyTransaction");
      const saved = await deps.loadSwapReservation(intentId);
      if (!saved || saved.transactionId !== txId || saved.intent.intentId !== intentId) {
        throw new ServiceUnavailableError("No matching stored swap reservation");
      }
      return reconcileSaucerSwap(saved);
    },
  };
}

/** Wire the live HCS lanes from server configuration and MongoDB collections. */
export function createHederaWeb3Service(params: {
  loadSwapReservation?: ReservationLookup;
  payerAccountId: string;
  privateKey: string;
  topicId: string;
  /** Separate project trading account (HEDERA_AGENT_ACCOUNT_ID); never the audit payer. */
  tradingAccountId?: string;
  /** Server-only Trading API key (UNISWAP_API_KEY); enables the Sepolia quote lane. */
  uniswapApiKey?: string;
  saveQuote?: SaveQuote;
  auditEvents: Collection<AuditEventRecord>;
  predictions: Collection<PredictionRecord>;
}): Web3Service {
  const publisher = createHcsPublisher({
    topicId: params.topicId,
    store: createMongoAuditEventStore(params.auditEvents),
    submitter: createSdkSubmitter({ payerAccountId: params.payerAccountId, privateKey: params.privateKey }),
    readProof: readHcsMessageProof,
  });
  const commitments = createCommitmentService({ store: createMongoPredictionStore(params.predictions), publisher, readProof: readHcsMessageProof });
  const tradingAccountId = params.tradingAccountId;
  if (tradingAccountId !== undefined && tradingAccountId === params.payerAccountId) {
    throw new Error("Trading account must be separate from the HCS audit payer");
  }
  const quoteHedera = tradingAccountId ? (request: TradeRequest) => quoteSaucerSwap(request, { actor: tradingAccountId }) : undefined;
  const loadSwapReservation: ReservationLookup = params.loadSwapReservation ?? (async intentId => {
    const executions = await getCollection<ExecutionReservationRecord>(COLLECTIONS.executions);
    return createMongoSwapReservationStore(executions).load(intentId);
  });
  const uniswapApiKey = params.uniswapApiKey;
  const quoteSepolia = uniswapApiKey ? (request: TradeRequest) => quoteUniswap(request, { apiKey: uniswapApiKey }) : undefined;
  const saveQuote: SaveQuote = params.saveQuote ?? (async (quote, providerQuote) => {
    const quotes = await getCollection<StoredQuoteRecord>(COLLECTIONS.quotes);
    await createMongoQuoteStore(quotes).save(quote, providerQuote);
  });
  return createWeb3Service({ publisher, commitments, quoteHedera, quoteSepolia, saveQuote, loadSwapReservation });
}
