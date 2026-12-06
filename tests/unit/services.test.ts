import { afterEach, describe, expect, it, vi } from "vitest";
import { GET as getHealth } from "@/app/api/health/route";
import { ServiceUnavailableError } from "@/lib/errors";
import { createServiceRegistry, unconfiguredENSService, unconfiguredWeb3Service } from "@/lib/services";
import {
  fixtureAgentIdentity,
  fixtureAgentReport,
  fixtureEvaluationResult,
  fixtureHederaTradeRequest,
  fixtureInvestigationReport,
  fixtureLiveApprovedIntent,
  fixtureObservedOutcome,
  fixturePolicyDecision,
  fixturePrediction,
  fixtureSignedPrediction,
  fixtureSignedReport,
} from "../fixtures/contracts";

describe("BASE-01 service factory and health endpoint", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("wires the real independent Web3 lanes while preserving overrides and quote-only readiness", async () => {
    const env = { MONGODB_URI: "mongodb://localhost/test", HEDERA_ACCOUNT_ID: "0.0.1", HEDERA_AGENT_ACCOUNT_ID: "0.0.2" };
    const registry = createServiceRegistry({ env });
    expect(registry.web3).not.toBe(unconfiguredWeb3Service);
    expect(registry.readiness.saucerswap).toBe(true);
    expect(registry.readiness.autonomousExecutionEnabled).toBe(false);
    expect(createServiceRegistry({ env, web3: unconfiguredWeb3Service }).web3).toBe(unconfiguredWeb3Service);
    expect(createServiceRegistry({ env: { ...env, HEDERA_AGENT_ACCOUNT_ID: "0.0.1" } }).readiness.saucerswap).toBe(false);
    await expect(createServiceRegistry({ env: {} }).web3.getQuote(fixtureHederaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
  });
  it("constructs the merged ENS adapter for configured reads and preserves dependency overrides", async () => {
    const env = { ENS_PARENT_NAME: "aura-test.eth", SEPOLIA_RPC_URL: "https://rpc.example.test" };
    const registry = createServiceRegistry({ env });
    expect(registry.ens).not.toBe(unconfiguredENSService);
    expect(registry.readiness.ens).toBe(false); // No signer configured; reads alone are not signing readiness.
    await expect(registry.ens.resolveAgent("liquidity.other.eth")).rejects.toThrow("outside the configured agent roster");
    expect(createServiceRegistry({ env, ens: unconfiguredENSService }).ens).toBe(unconfiguredENSService);
    expect(() => createServiceRegistry({ env: { ...env, ENS_AGENT_KEYS_JSON: "invalid" } })).toThrow("signer configuration is invalid");
  });
  it("does not expose configuration values in health errors", async () => {
    vi.stubEnv("ENABLE_TESTNET_EXECUTION", "sensitive-value");
    const response = await getHealth();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain("sensitive-value");
  });
  it("fails closed on unconfigured AI, ENS, and Web3 adapters without mock outputs", async () => {
    const services = createServiceRegistry({ env: {} });

    await expect(services.ai.investigate(fixtureHederaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
    expect(() => services.ai.evaluatePolicy(fixtureInvestigationReport)).toThrow(ServiceUnavailableError);
    expect(() => services.ai.evaluatePrediction(fixturePrediction, fixtureObservedOutcome)).toThrow(
      ServiceUnavailableError,
    );

    await expect(services.ens.discoverAgents()).rejects.toThrow(ServiceUnavailableError);
    await expect(services.ens.resolveAgent("market.aura-test.eth")).rejects.toThrow(ServiceUnavailableError);
    await expect(services.ens.signReport(fixtureAgentReport)).rejects.toThrow(ServiceUnavailableError);
    await expect(services.ens.verifySignature(fixtureSignedReport, fixtureAgentIdentity)).rejects.toThrow(
      ServiceUnavailableError,
    );
    await expect(services.ens.resolveAgentAt("market.aura-test.eth", "7123456")).rejects.toThrow(
      ServiceUnavailableError,
    );

    await expect(services.web3.getQuote(fixtureHederaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
    await expect(services.web3.commitPrediction(fixtureSignedPrediction)).rejects.toThrow(ServiceUnavailableError);
    await expect(services.web3.recordDecision(fixturePolicyDecision)).rejects.toThrow(ServiceUnavailableError);
    await expect(services.web3.prepareUserSwap(fixtureLiveApprovedIntent)).rejects.toThrow(ServiceUnavailableError);
    await expect(services.web3.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toThrow(ServiceUnavailableError);
    await expect(services.web3.verifyTransaction("hedera-testnet", "tx_1", "intent_1")).rejects.toThrow(
      ServiceUnavailableError,
    );
    await expect(services.web3.revealPrediction("pred_1")).rejects.toThrow(ServiceUnavailableError);
    await expect(services.web3.recordEvaluation(fixtureEvaluationResult)).rejects.toThrow(ServiceUnavailableError);
  });

  it("reports honest unconfigured integration readiness without exposing secrets", async () => {
    const response = await getHealth();
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      status: string;
      environment: string;
      readiness: Record<string, boolean>;
    };
    expect(body.status).toBe("ok");
    expect(body.environment).toBe("testnet-only");
    expect(body).toMatchObject({ readinessBasis: "CONFIGURATION_ONLY", liveVerification: "NOT_PERFORMED" });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.readiness.testnetExecutionEnabled).toBe(false);
    expect(body.readiness.autonomousExecutionEnabled).toBe(false);
    expect(JSON.stringify(body)).not.toContain("SECRET");
  });
});
