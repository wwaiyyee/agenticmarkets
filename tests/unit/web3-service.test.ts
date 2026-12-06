import { describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "@/lib/errors";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { CommitmentService } from "@/modules/web3/commitment";
import type { HcsPublisher, PublishResult } from "@/modules/web3/hedera/publisher";
import { PrivateKey } from "@hiero-ledger/sdk";
import { loadServerConfig } from "@/lib/config";
import type { Web3Service } from "@/shared/interfaces";
import { AuditPendingError, createConfiguredWeb3Service, createWeb3Service, lazyCollection } from "@/modules/web3/service";
import { fixtureEvaluationResult, fixtureHederaTradeRequest, fixtureSepoliaTradeRequest, fixtureLiveApprovedIntent, fixturePolicyDecision, fixtureSignedPrediction } from "../fixtures/contracts";

const liveDecision = { ...fixturePolicyDecision, provenance: "LIVE" as const };
const liveEvaluation = { ...fixtureEvaluationResult, provenance: "LIVE" as const };

function harness(result: Partial<PublishResult> = {}, quoteHedera?: Parameters<typeof createWeb3Service>[0]["quoteHedera"]) {
  const publish = vi.fn(async (input: Parameters<HcsPublisher["publish"]>[0]): Promise<PublishResult> =>
    result.status === "PENDING"
      ? { status: "PENDING", eventId: input.eventId, transactionId: "0.0.1@1.000000000", reason: "NOT_INDEXED" }
      : { status: "VERIFIED", receipt: { eventId: input.eventId, eventType: input.eventType, topicId: "0.0.2", sequenceNumber: "3", consensusTimestamp: "1.000000001", transactionId: "0.0.1@1.000000000", messageHash: "a".repeat(64), state: "VERIFIED", provenance: "LIVE" } });
  const commitments = { commitPrediction: vi.fn(async () => undefined), revealPrediction: vi.fn(async () => undefined) } as unknown as CommitmentService;
  return { service: createWeb3Service({ publisher: { publish, reconcile: vi.fn() } as unknown as HcsPublisher, commitments, quoteHedera }), publish, commitments };
}

describe("Web3Service HCS lanes", () => {
  it("anchors a live decision by its canonical digest under a stable event ID", async () => {
    const h = harness();
    const receipt = await h.service.recordDecision(liveDecision);
    expect(h.publish).toHaveBeenCalledWith({ eventType: "DECISION_FINALIZED", eventId: `decision-finalized:${liveDecision.investigationId}`,
      investigationId: liveDecision.investigationId, digest: sha256Hex(canonicalizeJson(liveDecision)) });
    expect(receipt.state).toBe("VERIFIED");
  });

  it("anchors evaluations, including expired unrevealed forecasts, with a reference to the commitment", async () => {
    const h = harness();
    await h.service.recordEvaluation(liveEvaluation);
    expect(h.publish).toHaveBeenLastCalledWith(expect.objectContaining({ eventType: "OUTCOME_EVALUATED", eventId: `outcome-evaluated:${liveEvaluation.predictionId}`, refs: [`prediction-committed:${liveEvaluation.predictionId}`] }));
    await h.service.recordEvaluation({ ...liveEvaluation, status: "EXPIRED_UNREVEALED", brierScore: null });
    expect(h.publish).toHaveBeenLastCalledWith(expect.objectContaining({ eventType: "EXPIRED_UNREVEALED", eventId: `expired-unrevealed:${liveEvaluation.predictionId}` }));
  });

  it("refuses to anchor fixture provenance", async () => {
    const h = harness();
    await expect(h.service.recordDecision(fixturePolicyDecision)).rejects.toThrow(ServiceUnavailableError);
    await expect(h.service.recordEvaluation(fixtureEvaluationResult)).rejects.toThrow(ServiceUnavailableError);
    expect(h.publish).not.toHaveBeenCalled();
  });

  it("surfaces pending mirror verification instead of returning an unverified receipt", async () => {
    const h = harness({ status: "PENDING" });
    await expect(h.service.recordDecision(liveDecision)).rejects.toBeInstanceOf(AuditPendingError);
  });

  it("delegates commitment and reveal to the commitment service", async () => {
    const h = harness();
    await h.service.commitPrediction(fixtureSignedPrediction);
    await h.service.revealPrediction("pred_test_01");
    expect(h.commitments.commitPrediction).toHaveBeenCalledWith(fixtureSignedPrediction);
    expect(h.commitments.revealPrediction).toHaveBeenCalledWith("pred_test_01");
  });

  it("routes Hedera quotes to the SaucerSwap lane only when it is configured", async () => {
    const quote = vi.fn(async () => ({ quoteId: "q" }) as never);
    const { service } = harness({}, quote);
    await service.getQuote(fixtureHederaTradeRequest);
    expect(quote).toHaveBeenCalledWith(fixtureHederaTradeRequest);
    await expect(service.getQuote(fixtureSepoliaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
  });

  it("returns a Sepolia quote only after storing it with its provider quote", async () => {
    const quote = { quoteId: "q-1" } as never;
    const providerQuote = { quoteId: "provider-q-1" } as never;
    const quoteSepolia = vi.fn(async () => ({ quote, providerQuote }));
    const saveQuote = vi.fn(async () => undefined);
    const service = createWeb3Service({ publisher: {} as HcsPublisher, commitments: {} as CommitmentService, quoteSepolia, saveQuote });
    await expect(service.getQuote(fixtureSepoliaTradeRequest)).resolves.toBe(quote);
    expect(saveQuote).toHaveBeenCalledWith(quote, providerQuote);
    saveQuote.mockRejectedValueOnce(new Error("db down"));
    await expect(service.getQuote(fixtureSepoliaTradeRequest)).rejects.toThrow("db down");
    const unsaved = createWeb3Service({ publisher: {} as HcsPublisher, commitments: {} as CommitmentService, quoteSepolia });
    await expect(unsaved.getQuote(fixtureSepoliaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
  });

  it("stores Hedera quotes when a quote store is configured", async () => {
    const quote = { quoteId: "q-h" } as never;
    const saveQuote = vi.fn(async () => undefined);
    const service = createWeb3Service({ publisher: {} as HcsPublisher, commitments: {} as CommitmentService, quoteHedera: vi.fn(async () => quote), saveQuote });
    await expect(service.getQuote(fixtureHederaTradeRequest)).resolves.toBe(quote);
    expect(saveQuote).toHaveBeenCalledWith(quote);
  });

  it("keeps quote and swap lanes closed until they are built", async () => {
    const { service } = harness();
    await expect(service.getQuote(fixtureHederaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
    await expect(service.prepareUserSwap(fixtureLiveApprovedIntent)).rejects.toThrow(ServiceUnavailableError);
    await expect(service.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toThrow(ServiceUnavailableError);
    await expect(service.verifyTransaction("hedera-testnet", "0.0.1@1.0", "intent")).rejects.toThrow(ServiceUnavailableError);
  });
});

describe("Web3Service swap lanes and initializer", () => {
  const userIntent = { ...fixtureLiveApprovedIntent, network: "ethereum-sepolia" as const, chainId: 11155111 as const, executionMode: "USER_SIGNED" as const };
  const receipt = { executionId: "e", intentId: "i", status: "CONFIRMED" } as never;

  it("is assignable to the shared Web3Service contract", () => {
    const service: Web3Service = createWeb3Service({});
    expect(typeof service.prepareUserSwap).toBe("function");
  });

  it("routes user preparation with the session wallet, autonomous execution and per-network verification", async () => {
    const userLane = { prepare: vi.fn(async () => []), verify: vi.fn(async () => receipt) };
    const agentExecutor = { execute: vi.fn(async () => receipt) };
    const loadSwapReservation = vi.fn(async () => null);
    const service = createWeb3Service({ userLane, agentExecutor, loadSwapReservation });
    await service.prepareUserSwap(userIntent, { sessionAddress: "0xabc" });
    expect(userLane.prepare).toHaveBeenCalledWith(userIntent, "0xabc");
    await service.prepareUserSwap(userIntent);
    expect(userLane.prepare).toHaveBeenLastCalledWith(userIntent, undefined);
    await expect(service.executeAgentSwap(fixtureLiveApprovedIntent)).resolves.toBe(receipt);
    await expect(service.verifyTransaction("ethereum-sepolia", "0xhash", "i")).resolves.toBe(receipt);
    expect(userLane.verify).toHaveBeenCalledWith("0xhash", "i");
    await expect(service.verifyTransaction("hedera-testnet", "0.0.1@1.0", "i")).rejects.toThrow("No matching stored swap reservation");
  });

  it("fails every unconfigured lane closed, including HCS", async () => {
    const service = createWeb3Service({ hcsUnavailableReason: "HCS configuration is invalid (bad key)" });
    await expect(service.recordDecision(liveDecision)).rejects.toThrow("bad key");
    await expect(service.commitPrediction(fixtureSignedPrediction)).rejects.toThrow(ServiceUnavailableError);
    await expect(service.revealPrediction("p")).rejects.toThrow(ServiceUnavailableError);
    await expect(service.recordEvaluation(liveEvaluation)).rejects.toThrow(ServiceUnavailableError);
    await expect(service.verifyTransaction("ethereum-sepolia", "0xhash", "i")).rejects.toThrow(ServiceUnavailableError);
  });

  it("connects lazy collections once, forwards calls and retries after a failed connection", async () => {
    const real = { findOne: vi.fn(async (filter: unknown) => ({ filter })), insertOne: vi.fn(), updateOne: vi.fn() };
    const resolve = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValue(real);
    const col = lazyCollection(resolve as never);
    await expect(col.findOne({ a: 1 })).rejects.toThrow("down");
    await expect(col.findOne({ a: 1 })).resolves.toEqual({ filter: { a: 1 } });
    await col.findOne({ b: 2 });
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  describe("createConfiguredWeb3Service", () => {
    const key = PrivateKey.generateECDSA().toStringRaw();
    const config = loadServerConfig({
      MONGODB_URI: "mongodb://localhost:1/aura-unit", HEDERA_ACCOUNT_ID: "0.0.1001", HEDERA_PRIVATE_KEY: key, HEDERA_TOPIC_ID: "0.0.1002",
      HEDERA_AGENT_ACCOUNT_ID: "0.0.1003", HEDERA_AGENT_PRIVATE_KEY: key, UNISWAP_API_KEY: "k", SEPOLIA_RPC_URL: "https://rpc.invalid",
    });
    const empty = () => ({ findOne: vi.fn(async () => null), insertOne: vi.fn(), updateOne: vi.fn() });
    const collections = (() => empty()) as never;

    it("leaves every lane closed without MongoDB", async () => {
      const service = createConfiguredWeb3Service(loadServerConfig({ UNISWAP_API_KEY: "k" }), {});
      await expect(service.getQuote(fixtureSepoliaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
      await expect(service.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toThrow(ServiceUnavailableError);
    });

    it("wires guarded swap lanes that block without stored quote, audit or session wallet", async () => {
      const service = createConfiguredWeb3Service(config, {}, { collections, flags: () => ({ executionEnabled: true, autonomousEnabled: true }) });
      await expect(service.prepareUserSwap(userIntent, { sessionAddress: userIntent.actor })).rejects.toMatchObject({ code: "BLOCKED" });
      await expect(service.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toMatchObject({ code: "BLOCKED" });
      await expect(service.verifyTransaction("ethereum-sepolia", "0x" + "a".repeat(64), "i")).rejects.toThrow("No prepared swap");
      await expect(service.verifyTransaction("hedera-testnet", "0.0.1003@1.000000000", "i")).rejects.toThrow("No matching stored swap reservation");
    });

    it("keeps execution off by default and closes the autonomous lane on invalid limits or a shared payer", async () => {
      const off = createConfiguredWeb3Service(config, {}, { collections });
      await expect(off.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toMatchObject({ code: "BLOCKED" });
      const badLimits = createConfiguredWeb3Service(config, { AURA_AGENT_MAX_SWAP_TINYBARS: "-1" }, { collections });
      await expect(badLimits.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toThrow(/limits are invalid/);
      const shared = createConfiguredWeb3Service({ ...config, HEDERA_AGENT_ACCOUNT_ID: "0.0.1001" }, {}, { collections });
      await expect(shared.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toThrow(/separate from the HCS audit payer/);
      await expect(shared.getQuote(fixtureHederaTradeRequest)).rejects.toThrow(ServiceUnavailableError);
      const badKey = createConfiguredWeb3Service({ ...config, HEDERA_AGENT_PRIVATE_KEY: "not-a-key", HEDERA_PRIVATE_KEY: "not-a-key" }, {}, { collections });
      await expect(badKey.executeAgentSwap(fixtureLiveApprovedIntent)).rejects.toThrow(/not a valid ECDSA key/);
      await expect(badKey.recordDecision(liveDecision)).rejects.toThrow(/HCS configuration is invalid/);
    });
  });
});
