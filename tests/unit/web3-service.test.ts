import { describe, expect, it, vi } from "vitest";
import { ServiceUnavailableError } from "@/lib/errors";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { CommitmentService } from "@/modules/web3/commitment";
import type { HcsPublisher, PublishResult } from "@/modules/web3/hedera/publisher";
import { AuditPendingError, createWeb3Service } from "@/modules/web3/service";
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
