import "server-only";
import { getIntegrationReadiness, loadServerConfig, type IntegrationReadiness } from "./config";
import { ServiceUnavailableError } from "./errors";
import type { AIService, ENSService, Web3Service } from "@/shared/interfaces";
import { createEnsService } from "@/modules/ens/service";
import { createConfiguredWeb3Service } from "@/modules/web3/service";
import { SAUCERSWAP_TESTNET } from "@/modules/web3/saucerswap/config";
import { UNISWAP_SEPOLIA } from "@/modules/web3/uniswap/config";
import { readHcsMessageProof } from "@/modules/web3/hedera/mirror";
import { encodeHcsEvent } from "@/modules/web3/hedera/events";
import { consensusBefore } from "@/modules/web3/commitment";
import { canonicalizeJson, computePredictionCommitmentHash } from "@/shared/canonical";
import { COLLECTIONS, getCollection } from "./mongodb";
import { SignedPredictionSchema, CommitmentReceiptSchema, Sha256HexSchema } from "@/shared/schemas";
import { z } from "zod";
import type { ApprovedTradeIntent, CommitmentReceipt, SignedPrediction } from "@/shared/types";

export type ServiceRegistry = {
  ai: AIService;
  ens: ENSService;
  web3: Web3Service;
  readiness: IntegrationReadiness;
};

function unavailable(serviceName: string, methodName: string): never {
  throw new ServiceUnavailableError(`${serviceName}.${methodName} is unavailable until live adapter is configured.`);
}

export const unconfiguredAIService: AIService = {
  async investigate() {
    return unavailable("AIService", "investigate");
  },
  evaluatePolicy() {
    return unavailable("AIService", "evaluatePolicy");
  },
  evaluatePrediction() {
    return unavailable("AIService", "evaluatePrediction");
  },
};

export const unconfiguredENSService: ENSService = {
  async discoverAgents() {
    return unavailable("ENSService", "discoverAgents");
  },
  async resolveAgent() {
    return unavailable("ENSService", "resolveAgent");
  },
  async signReport() {
    return unavailable("ENSService", "signReport");
  },
  async verifySignature() {
    return unavailable("ENSService", "verifySignature");
  },
  async resolveAgentAt() {
    return unavailable("ENSService", "resolveAgentAt");
  },
};

export const unconfiguredWeb3Service: Web3Service = {
  async getQuote() {
    return unavailable("Web3Service", "getQuote");
  },
  async commitPrediction() {
    return unavailable("Web3Service", "commitPrediction");
  },
  async recordDecision() {
    return unavailable("Web3Service", "recordDecision");
  },
  async prepareUserSwap() {
    return unavailable("Web3Service", "prepareUserSwap");
  },
  async executeAgentSwap() {
    return unavailable("Web3Service", "executeAgentSwap");
  },
  async verifyTransaction() {
    return unavailable("Web3Service", "verifyTransaction");
  },
  async revealPrediction() {
    return unavailable("Web3Service", "revealPrediction");
  },
  async recordEvaluation() {
    return unavailable("Web3Service", "recordEvaluation");
  },
};

export type ServiceOverrides = Partial<Pick<ServiceRegistry, "ai" | "ens" | "web3">> & {
  env?: Record<string, string | undefined>;
};

/**
 * Server-side service factory connecting AI, ENS, and Web3 via shared interfaces.
 * Unconfigured adapters fail closed with ServiceUnavailableError instead of synthetic outputs.
 */
export function createServiceRegistry(overrides: ServiceOverrides = {}): ServiceRegistry {
  const config = loadServerConfig(overrides.env);
  return {
    ai: overrides.ai ?? unconfiguredAIService,
    ens: overrides.ens ?? (config.ENS_PARENT_NAME && config.SEPOLIA_RPC_URL
      ? createEnsService({ parentName: config.ENS_PARENT_NAME, rpcUrl: config.SEPOLIA_RPC_URL, agentKeysJson: config.ENS_AGENT_KEYS_JSON })
      : unconfiguredENSService),
    web3: overrides.web3 ?? createConfiguredWeb3Service(config, overrides.env ?? process.env),
    readiness: getIntegrationReadiness(config),
  };
}

/** Explicit server-auth context adapter; no client address is forwarded as session authority. */
export function createUserSwapPreparer() {
  const config = loadServerConfig();
  const service = createConfiguredWeb3Service(config, process.env);
  return (intent: ApprovedTradeIntent, sessionAddress: string) => service.prepareUserSwap(intent, { sessionAddress });
}
export function getAllowedExecutionRouter(network: "ethereum-sepolia" | "hedera-testnet") {
  return network === "ethereum-sepolia" ? UNISWAP_SEPOLIA.universalRouter : SAUCERSWAP_TESTNET.routerV1;
}

/** Re-read the exact original stored preimage and exact mirror event, including nanosecond timing. */
export async function verifyStoredCommitment(signed: SignedPrediction, receipt: CommitmentReceipt): Promise<boolean> {
  try {
    const collection = await getCollection(COLLECTIONS.predictions);
    const row = z.object({ signedPrediction: SignedPredictionSchema, salt: Sha256HexSchema, commitmentHash: Sha256HexSchema,
      commitEventId: z.string(), receipt: CommitmentReceiptSchema, status: z.enum(["COMMITTED", "REVEALED"]) }).parse(await collection.findOne({ predictionId: signed.prediction.predictionId }));
    if (canonicalizeJson(row.signedPrediction) !== canonicalizeJson(signed) || canonicalizeJson(row.receipt) !== canonicalizeJson(receipt) ||
        receipt.state !== "VERIFIED" || receipt.provenance !== "LIVE" || computePredictionCommitmentHash(signed, row.salt) !== row.commitmentHash ||
        !consensusBefore(receipt.consensusTimestamp, signed.prediction.commitDeadline) || !consensusBefore(receipt.consensusTimestamp, signed.prediction.observationStart)) return false;
    const event = encodeHcsEvent({ eventType: "PREDICTION_COMMITTED", eventId: row.commitEventId, predictionId: signed.prediction.predictionId,
      investigationId: signed.prediction.investigationId, agent: signed.prediction.agent.ensName, digest: row.commitmentHash });
    if (event.messageHash !== receipt.messageHash) return false;
    const proof = await readHcsMessageProof({ topicId: receipt.topicId, transactionId: receipt.transactionId, message: event.message });
    return proof.sequenceNumber === receipt.sequenceNumber && proof.consensusTimestamp === receipt.consensusTimestamp;
  } catch { return false; }
}
