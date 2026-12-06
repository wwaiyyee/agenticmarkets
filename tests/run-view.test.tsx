import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { z } from "zod";
import { AgentFlow } from "@/components/AgentFlow";
import { deriveRunView, formatAmount, hashscanTx, summarize } from "@/lib/run-view";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";

type State = z.infer<typeof TradeAnalysisStatusSchema>;
const id = "a".repeat(64), at = "2026-12-06T10:00:00.000Z";
const ok = (detail: string) => ({ status: "SUCCEEDED" as const, updatedAt: at, detail });
const report = (recommendation: string, riskScore: number, reasoning: string) => ({ status: "AVAILABLE", recommendation, riskScore, reasoning, evidence: [{ value: `Observed for ${recommendation}`, source: "test-only source", observedAt: at }] });
const quote = { tokenIn: "HBAR", tokenOut: "0.0.1183558", amountIn: "100000000", expectedOut: "55175906", minOut: "54624146" };
const completed = (overrides: Partial<State> = {}) => ({
  investigationId: id, status: "COMPLETED",
  progress: { discovery: ok("6 of 6 resolved."), quote: ok("Quote bound."), sources: ok("Sources ready."), market: ok("Market done."), security: ok("Security done."), liquidity: ok("Liquidity done."),
    merge: ok("Merged."), sign: ok("3 of 3 signed."), commitment: ok("Forecast committed on HCS topic 0.0.11750180, sequence 11."), redteam: ok("1 challenge."),
    simulation: ok("Stress done."), decision: ok("Decision signed."), policy: ok("REVIEW.") },
  result: {
    trade: { request: { amountIn: "100000000", tokenIn: "HBAR" }, quoteResult: { status: "AVAILABLE", quote }, roster: [] },
    analysis: { policy: { decision: "REVIEW", analysisRecommendation: "REVIEW", score: 41 },
      marketReport: report("INVESTIGATE", 85, "Testnet volatility is high. More detail follows here."), securityReport: report("INVESTIGATE", 40, "HTS key ownership unavailable."),
      liquidityReport: report("APPROVE", 10, "Pool depth is adequate."), redteamReport: report("INVESTIGATE", 50, "Challenged the HTS keys."),
      simulationReport: report("APPROVE", 20, "Stress checks mostly pass."), decisionReport: report("APPROVE", 30, "Proceed with review.") },
  },
  ...overrides,
}) as unknown as State;
afterEach(cleanup);

it("formats raw amounts with token decimals and links Hedera transaction IDs to HashScan", () => {
  expect(formatAmount("55175906", "0.0.1183558")).toBe("55.1759 SAUCE");
  expect(formatAmount("100000000", "HBAR")).toBe("1 HBAR");
  expect(formatAmount("not-a-number", "HBAR")).toBeUndefined();
  expect(hashscanTx("hedera-testnet", "0.0.11755482@1796563524.988800074")).toBe("https://hashscan.io/testnet/transaction/0.0.11755482-1796563524-988800074");
  expect(hashscanTx("ethereum-sepolia", "0xabc")).toBe("https://sepolia.etherscan.io/tx/0xabc");
  expect(summarize("One. Two. Three.", 9)).toBe("One. Two. …");
});

it("headlines a running analysis with the backend's current stage and no invented facts", () => {
  const view = deriveRunView({ investigationId: id, status: "RUNNING", progress: { discovery: ok("6 of 6 resolved."), market: { status: "RUNNING", updatedAt: at, detail: "Reading candles." } } } as State);
  expect(view.headline).toMatchObject({ tone: "running", title: "Agents are analysing your swap", detail: "Market agent: Reading candles." });
  expect(view.phases.find(phase => phase.id === "agents")?.tone).toBe("running");
  expect(view.phases.find(phase => phase.id === "swap")?.tone).toBe("idle");
  expect(view.facts).toEqual([]);
});

it("asks for approval after analysis and lists only the key facts, with the forecast on HCS", () => {
  const view = deriveRunView(completed());
  expect(view.headline).toMatchObject({ tone: "waiting", title: "Your approval is needed" });
  expect(view.facts.map(fact => [fact.label, fact.value])).toEqual([
    ["You pay", "1 HBAR"], ["You get (quoted)", "55.1759 SAUCE · min 54.6241 SAUCE"], ["Policy", "REVIEW · risk 41/100"], ["Forecast on HCS", "#11"]]);
  expect(view.facts.at(-1)?.href).toBe("https://hashscan.io/testnet/topic/0.0.11750180");
  expect(view.overridden).toBe(false);
});

it("shows a confirmed swap with the received amount, both HCS records and the demo override flag", () => {
  const view = deriveRunView(completed({
    review: { resultDigest: "b".repeat(64), decision: "APPROVE", authorizeAudit: true, authorizeExecution: true, reviewedAt: at },
    continuation: { status: "CONFIRMED", updatedAt: at, reasons: ["TESTNET DEMO OVERRIDE: owner executed a REVIEW decision.", "Overridden: weighted risk"],
      decision: { policyVersion: "aura-policy@1+testnet-demo-override" }, auditReceipt: { topicId: "0.0.11750180", sequenceNumber: "12" },
      receipt: { status: "SUCCESS", network: "hedera-testnet", transactionRef: "0.0.11755482@1796563524.988800074", actualAmountOut: "54936826" } },
  } as unknown as Partial<State>));
  expect(view.headline).toMatchObject({ tone: "done", title: "Swap confirmed", detail: "You received 54.9368 SAUCE." });
  expect(view.overridden).toBe(true);
  const facts = Object.fromEntries(view.facts.map(fact => [fact.label, fact]));
  expect(facts["You received"].value).toBe("54.9368 SAUCE");
  expect(facts["Policy"].value).toContain("demo override");
  expect(facts["Decision on HCS"]).toMatchObject({ value: "#12", href: "https://hashscan.io/testnet/topic/0.0.11750180" });
  expect(facts["Swap transaction"].href).toBe("https://hashscan.io/testnet/transaction/0.0.11755482-1796563524-988800074");
});

it("explains a blocked swap with the first real reason, not the override notes", () => {
  const view = deriveRunView(completed({
    review: { resultDigest: "b".repeat(64), decision: "APPROVE", authorizeAudit: true, authorizeExecution: true, reviewedAt: at },
    continuation: { status: "INELIGIBLE", updatedAt: at, reasons: ["TESTNET DEMO OVERRIDE: x", "Overridden: y", "The quote expired before execution."] },
  } as unknown as Partial<State>));
  expect(view.headline).toMatchObject({ title: "Swap not executed", detail: "The quote expired before execution." });
});

it("draws every stage as a node and shows an agent's result when hovered, pinned on click", () => {
  render(<AgentFlow state={completed()} />);
  const graph = screen.getByRole("region", { name: "Agent flow" });
  expect(within(graph).getByRole("button", { name: "Market: Done" }).getAttribute("data-tone")).toBe("done");
  expect(within(graph).getByRole("button", { name: "You: Waiting" })).toBeTruthy();
  expect(within(graph).getByRole("button", { name: "Swap: Not started" })).toBeTruthy();
  // Default selection is the step waiting on the user.
  expect(screen.getByRole("heading", { level: 3 }).textContent).toMatch(/You/);
  fireEvent.mouseEnter(within(graph).getByRole("button", { name: "Market: Done" }));
  expect(screen.getByText(/Testnet volatility is high/)).toBeTruthy();
  expect(screen.getByText("Risk 85/100")).toBeTruthy();
  fireEvent.click(within(graph).getByRole("button", { name: "Liquidity: Done" }));
  fireEvent.mouseLeave(graph.querySelector(".agent-graph")!);
  expect(screen.getByText("PINNED")).toBeTruthy();
  expect(screen.getByText(/Pool depth is adequate/)).toBeTruthy();
});
