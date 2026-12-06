import "server-only";
import { getIntegrationReadiness, loadServerConfig, type IntegrationReadiness } from "./config";
import { ServiceUnavailableError } from "./errors";
import type { AIService, ENSService, Web3Service } from "@/shared/interfaces";
import { createEnsService } from "@/modules/ens/service";
import { createConfiguredWeb3Service } from "@/modules/web3/service";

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
