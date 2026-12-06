import { beforeEach, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { commitMarketForecast, marketSigningKey, type ForecastCommitmentDeps } from "@/lib/forecast-commitment";
import type { InvestigationState } from "@/modules/ai/agents/types";
import type { PrivateForecast } from "@/lib/forecast-record";
import type { CommitmentReceipt } from "@/shared/types";
import { fixtureAgentIdentity, fixtureAgentReport, fixtureCommitmentReceipt } from "../fixtures/contracts";

// Test-only key; it controls nothing outside this test.
const key = `0x${"11".repeat(32)}`;
const NOW = Date.parse("2026-12-06T10:00:00.000Z");
const agent = { ...fixtureAgentIdentity, role: "market" as const, signingAddress: privateKeyToAccount(key as `0x${string}`).address, provenance: "LIVE" as const };
const report = { ...fixtureAgentReport, investigationId: "inv-1", role: "market" as const, identitySnapshot: agent, provenance: "LIVE" as const };
const learned = { modelId: "test-model", modelVersion: "1", artifactSha256: "d".repeat(64), target: "price-in-range" as const, probabilityBps: 6200,
  baselinePriceUsd: 0.05, lowerPriceUsd: 0.0475, upperPriceUsd: 0.0525, observationStart: "2026-12-06T10:10:00.000Z", observationEnd: "2026-12-06T10:40:00.000Z",
  source: "saucerswap-testnet-candles", sourcePayloadDigest: "e".repeat(64) };
const state = (overrides: Partial<InvestigationState> = {}) => ({ tokenSymbol: "SAUCE", tokenAddress: "0.0.1183558", chainId: 296, learnedPrediction: learned,
  reportIdentities: { market: { status: "VERIFIED", signedReport: { report, reportHash: "f".repeat(64), signature: `0x${"0".repeat(130)}` } } }, ...overrides } as unknown as InvestigationState);
const verifiedReceipt: CommitmentReceipt = { ...fixtureCommitmentReceipt, eventType: "PREDICTION_COMMITTED", state: "VERIFIED", provenance: "LIVE" };

let stored: PrivateForecast | null;
const calls: string[] = [];
function deps(overrides: Partial<ForecastCommitmentDeps> = {}): ForecastCommitmentDeps & { commitPrediction: ReturnType<typeof vi.fn> } {
  const commitPrediction = vi.fn(async () => { calls.push("commit"); return verifiedReceipt; });
  return {
    investigationId: "inv-1", network: "hedera-testnet", marketSigningKey: key, now: () => NOW, web3: { commitPrediction }, commitPrediction,
    load: async () => stored,
    save: vi.fn(async (forecast: PrivateForecast) => { calls.push("save"); stored ??= forecast; return stored; }),
    saveReceipt: vi.fn(async (_id: string, receipt: CommitmentReceipt, scheduleId?: string) => { calls.push(`receipt:${receipt.state}:${scheduleId ?? "-"}`); }),
    verifyCommitment: vi.fn(async () => { calls.push("verify"); return true; }),
    schedule: vi.fn(async () => { calls.push("schedule"); return "schedule-1"; }),
    reportEvaluation: vi.fn(async (progress: { status: string; detail: string }) => { calls.push(`evaluation:${progress.status}`); }),
    ...overrides,
  };
}
beforeEach(() => { stored = null; calls.length = 0; });

it("signs, persists privately before committing, verifies the receipt and schedules evaluation", async () => {
  const d = deps();
  const outcome = await commitMarketForecast(state(), d);
  expect(outcome).toEqual({ status: "SUCCEEDED", detail: expect.stringMatching(/committed on HCS topic .* evaluation scheduled/) });
  expect(calls).toEqual(["save", "commit", "verify", "schedule", "receipt:VERIFIED:schedule-1", "evaluation:WAITING"]);
  expect(vi.mocked(d.reportEvaluation!).mock.calls[0][0].detail).toBe(`Evaluation scheduled for after ${learned.observationEnd}. Forecast contents stay private until reveal.`);
  const prediction = stored!.signedPrediction.prediction;
  expect(prediction).toMatchObject({ investigationId: "inv-1", network: "hedera-testnet", pair: "0.0.1183558/USD", pBps: 6200, baselinePrice: "0.05",
    commitDeadline: learned.observationStart, observationStart: learned.observationStart, samplingRule: "CLOSE_AT_OR_BEFORE_END", outcomeTolerance: "0", provenance: "LIVE" });
  expect(stored!.originalReport).toEqual(report);
  expect(d.commitPrediction).toHaveBeenCalledWith(stored!.signedPrediction);
});

it("reuses the saved signed forecast on retry instead of signing a replacement", async () => {
  await commitMarketForecast(state(), deps({ verifyCommitment: async () => false }));
  const first = stored!.signedPrediction;
  calls.length = 0;
  const retry = deps({ marketSigningKey: undefined });
  expect((await commitMarketForecast(state(), retry)).status).toBe("SUCCEEDED");
  expect(retry.commitPrediction).toHaveBeenCalledWith(first);
  expect(retry.save).not.toHaveBeenCalled();
});

it("keeps the saved forecast and reports pending when the HCS commit fails", async () => {
  const d = deps({ web3: { commitPrediction: async () => { throw new Error("mirror timeout"); } } });
  const outcome = await commitMarketForecast(state(), d);
  expect(outcome.status).toBe("WAITING");
  expect(outcome.detail).toMatch(/A retry reuses the saved forecast/);
  expect(stored).not.toBeNull();
  expect(d.saveReceipt).not.toHaveBeenCalled();
});

it("stores an unverified receipt without scheduling evaluation", async () => {
  const d = deps({ web3: { commitPrediction: async () => ({ ...verifiedReceipt, state: "SUBMITTED" as const }) } });
  expect((await commitMarketForecast(state(), d)).status).toBe("WAITING");
  expect(calls).toContain("receipt:SUBMITTED:-");
  expect(d.schedule).not.toHaveBeenCalled();
});

it("signs nothing without an approved model, a verified market report, a timely window or a key", async () => {
  const noModel = deps();
  expect((await commitMarketForecast(state({ learnedPrediction: undefined }), noModel)).detail).toMatch(/No approved market forecast model/);
  expect((await commitMarketForecast(state({ reportIdentities: { market: { status: "FAILED", reason: "x" } } }), noModel)).status).toBe("WAITING");
  const late = { ...learned, observationStart: "2026-12-06T10:00:30.000Z" };
  expect((await commitMarketForecast(state({ learnedPrediction: late }), noModel)).detail).toMatch(/opens after HCS consensus/);
  expect((await commitMarketForecast(state(), deps({ marketSigningKey: undefined }))).detail).toMatch(/signing key is not configured/);
  expect(noModel.save).not.toHaveBeenCalled();
  expect(noModel.commitPrediction).not.toHaveBeenCalled();
});

it("never throws, even when storage fails", async () => {
  const outcome = await commitMarketForecast(state(), deps({ save: async () => { throw new Error("db down"); } }));
  expect(outcome.status).toBe("WAITING");
});

it("reads only a well-formed market key from ENS_AGENT_KEYS_JSON", () => {
  expect(marketSigningKey(JSON.stringify({ market: key, liquidity: `0x${"22".repeat(32)}` }))).toBe(key);
  expect(marketSigningKey(JSON.stringify({ market: `0x${"1".repeat(40)}` }))).toBeUndefined();
  expect(marketSigningKey("{not json")).toBeUndefined();
  expect(marketSigningKey(undefined)).toBeUndefined();
});
