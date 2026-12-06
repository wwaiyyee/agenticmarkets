import { describe, expect, it, vi } from "vitest";
import { createInvestigationHandler } from "@/lib/investigate";
const request = (body: unknown, origin = "https://aura.test") => new Request("https://aura.test/api/investigate", { method: "POST", headers: { origin }, body: JSON.stringify(body) });
const input = { tokenSymbol: "TEST", tokenAddress: "0x" + "1".repeat(40), chainId: 11155111 };
describe("read-only investigation route", () => {
  it("requires origin, session, valid testnet input and rate budget before invoking agents", async () => {
    const run = vi.fn();
    const liquidityIdentity = vi.fn();
    const handler = createInvestigationHandler({ origin: () => "https://aura.test", session: async () => null, run, liquidityIdentity });
    expect((await handler(request(input, "https://evil.test"))).status).toBe(403);
    expect((await handler(request(input))).status).toBe(401);
    const signed = createInvestigationHandler({ origin: () => "https://aura.test", session: async () => ({ address: "test" }), limit: async () => false, run });
    expect((await signed(request({ ...input, chainId: 1 }))).status).toBe(400);
    expect((await signed(request(input))).status).toBe(429);
    expect(run).not.toHaveBeenCalled();
    expect(liquidityIdentity).not.toHaveBeenCalled();
  });
});

it("executes all stages for signed analysis without requiring ENS and withholds execution", async () => {
  const { runInvestigation } = await import("@/modules/ai/agents/investigation-graph");
  const handler = createInvestigationHandler({ origin: () => "https://aura.test", session: async () => ({ address: "test" }), limit: async () => true,
    run: (symbol, address, chain) => runInvestigation(symbol, address, chain) });
  const response = await handler(request(input));
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.completedStages).toContain("human_review");
  expect(body.completedStages).toContain("simulation");
  expect(body.decisionReport.recommendation).not.toBe("APPROVE");
  expect(body.policy.executionEligible).toBe(false);
  expect(body.mode).toBe("READ_ONLY_UNSIGNED");
  expect(body.observations).toBeUndefined();
});

it("labels native HBAR's wrapped market context explicitly without misbinding evidence", async () => {
  const { runInvestigation } = await import("@/modules/ai/agents/investigation-graph");
  const run = vi.fn((symbol: string, address: string, chain?: number) => runInvestigation(symbol, address, chain));
  const handler = createInvestigationHandler({ origin: () => "https://aura.test", session: async () => ({ address: "test" }), limit: async () => true, run });
  const response = await handler(request({ tokenSymbol: "HBAR", tokenAddress: "HBAR", chainId: 296 }));
  const result = await response.json();
  expect(run.mock.calls[0].slice(0, 3)).toEqual(["WHBAR", "0.0.15058", 296]);
  expect(result.instrument.note).toContain("Requested native HBAR");
  expect(result.policy.executionEligible).toBe(false);
});
