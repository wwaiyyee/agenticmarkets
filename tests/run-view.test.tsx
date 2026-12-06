import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { z } from "zod";
import { AgentFlow } from "@/components/AgentFlow";
import { ReviewPanel } from "@/components/ReviewPanel";
import { RunStatusWidget } from "@/components/RunStatusWidget";
vi.mock("@/components/SignPreparedSwap", () => ({ SignPreparedSwap: () => null }));
vi.mock("@/lib/fee-payment", async importOriginal => ({ ...await importOriginal<typeof import("@/lib/fee-payment")>(), useFeeSchedule: vi.fn(() => ({ enabled: false })), payFee: vi.fn() }));
vi.mock("@/lib/wagmi", () => ({ wagmiConfig: {} }));
import { payFee, useFeeSchedule } from "@/lib/fee-payment";
import { deriveComparison, deriveEconomics, deriveRunView, formatAmount, hashscanTx, humanize, keyPoints, needsFreshRun, summarize } from "@/lib/run-view";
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
    trade: { request: { amountIn: "100000000", tokenIn: "HBAR", slippageBps: 100 }, quoteResult: { status: "AVAILABLE", quote }, roster: [] },
    analysis: { policy: { decision: "REVIEW", analysisRecommendation: "REVIEW", score: 41 },
      marketReport: report("INVESTIGATE", 85, "Testnet volatility is high. More detail follows here."), securityReport: report("INVESTIGATE", 40, "HTS key ownership unavailable."),
      liquidityReport: report("APPROVE", 10, "Pool depth is adequate."), redteamReport: report("INVESTIGATE", 50, "Challenged the HTS keys."),
      simulationReport: report("APPROVE", 20, "Stress checks mostly pass."), decisionReport: report("APPROVE", 30, "Proceed with review.") },
  },
  ...overrides,
}) as unknown as State;
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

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
    ["You pay", "1 HBAR"], ["AURA analysis fee", "$1.00 · not collected on testnet"], ["You get (quoted)", "55.1759 SAUCE · min 54.6241 SAUCE"]]);
  expect(view.answers.map(item => [item.question, item.answer])).toEqual([
    ["Should I trade?", "Only with your review"], ["Under what conditions?", "At least 54.6241 SAUCE"], ["Can I trust it?", "0 of 6 reports signed"]]);
  expect(view.answers[1].detail).toMatch(/^Slippage at most 1%/);
  expect(view.answers[2].links[0]).toMatchObject({ label: "Forecast", value: "HCS #11", href: "https://hashscan.io/testnet/topic/0.0.11750180" });
  expect(view.overridden).toBe(false);
});

it("shows a confirmed swap with the received amount, both HCS records and the demo override flag", () => {
  const view = deriveRunView(completed({
    review: { resultDigest: "b".repeat(64), decision: "APPROVE", authorizeAudit: true, authorizeExecution: true, reviewedAt: at },
    continuation: { status: "CONFIRMED", updatedAt: at, reasons: ["TESTNET DEMO OVERRIDE: owner executed a REVIEW decision.", "Overridden: weighted risk"],
      decision: { policyVersion: "aura-policy@1+testnet-demo-override" }, auditReceipt: { topicId: "0.0.11750180", sequenceNumber: "12", transactionId: "0.0.11749638@1796563510.000000001" },
      receipt: { status: "SUCCESS", network: "hedera-testnet", transactionRef: "0.0.11755482@1796563524.988800074", actualAmountOut: "54936826" } },
  } as unknown as Partial<State>));
  expect(view.headline).toMatchObject({ tone: "done", title: "Swap confirmed", detail: "You received 54.9368 SAUCE." });
  expect(view.overridden).toBe(true);
  const facts = Object.fromEntries(view.facts.map(fact => [fact.label, fact]));
  expect(facts["You received"].value).toBe("54.9368 SAUCE");
  expect(view.answers[0].detail).toContain("demo override");
  expect(facts["Decision on HCS"]).toMatchObject({ value: "#12", href: "https://hashscan.io/testnet/transaction/0.0.11749638-1796563510-000000001" });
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
  expect(within(graph).getByRole("button", { name: "Liquidity: Done" }).getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByText(/Pool depth is adequate/)).toBeTruthy();
});

it("turns backend text into readable points without splitting Hedera IDs", () => {
  const text = "Pool depth heuristic. Provider quote 578c98aa-b4c1-46a3-82ce-3e29c0a189f4: 1000000000 raw HBAR → 549132547 raw 0.0.1183558. TVL USD: 88193882.67; 24h volume USD: 8951444.22.";
  expect(keyPoints(text)).toEqual(["Pool depth heuristic.", "Provider quote: 10 HBAR → 549.1325 SAUCE.", "TVL: $88.19M; 24h volume: $8.95M."]);
  expect(humanize(`digest 0x${"ab".repeat(32)}`)).toBe("digest 0xabab…abab");
});

it("links the agent's ENS name, signer and the quote tokens to their explorers", () => {
  const state = completed();
  const identitySnapshot = { ensName: "market.wendy123.eth", signingAddress: "0x471c000000000000000000000000000000E972", resolvedAtBlock: "9800000" };
  (state.result!.analysis as Record<string, unknown>).reportIdentities = { market: { status: "VERIFIED", signedReport: { report: { identitySnapshot } } } };
  render(<AgentFlow state={state} />);
  const graph = screen.getByRole("region", { name: "Agent flow" });
  fireEvent.mouseEnter(within(graph).getByRole("button", { name: "Market: Done" }));
  expect(screen.getByRole("link", { name: /market\.wendy123\.eth/ }).getAttribute("href")).toBe("https://sepolia.app.ens.domains/market.wendy123.eth");
  expect(screen.getByRole("link", { name: /0x471c…E972/ }).getAttribute("href")).toBe("https://sepolia.etherscan.io/address/0x471c000000000000000000000000000000E972");
  expect(screen.getByRole("link", { name: /block 9800000/ }).getAttribute("href")).toBe("https://sepolia.etherscan.io/block/9800000");
  fireEvent.mouseEnter(within(graph).getByRole("button", { name: /Live data/ }));
  expect(screen.getByRole("link", { name: /SAUCE/ }).getAttribute("href")).toBe("https://hashscan.io/testnet/token/0.0.1183558");
  fireEvent.mouseEnter(within(graph).getByRole("button", { name: /Sign & forecast/ }));
  expect(screen.getByRole("link", { name: /mirror node/ }).getAttribute("href")).toBe("https://testnet.mirrornode.hedera.com/api/v1/topics/0.0.11750180/messages/11");
});

it("approves with one button that carries both consents, and declines with neither", async () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ queued: true }), { status: 202 }));
  vi.stubGlobal("fetch", fetchMock);
  const state = { ...completed(), resultDigest: "d".repeat(64) } as State;
  render(<ReviewPanel state={state} compact />);
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Approve & swap" }));
  await screen.findByText(/approval workflow is running/);
  expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ decision: "APPROVE", authorizeAudit: true, authorizeExecution: true });
  fireEvent.click(screen.getByRole("button", { name: "Decline" }));
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(JSON.parse((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ decision: "DECLINE", authorizeAudit: false, authorizeExecution: false });
});

const withDeadline = (expiresAt: string, overrides: Partial<State> = {}) => {
  const state = { ...completed(overrides), resultDigest: "d".repeat(64) } as State;
  (state.result!.trade.quoteResult as { quote: Record<string, unknown> }).quote.expiresAt = expiresAt;
  return state;
};

it("counts down a live quote next to Approve, then removes Approve and offers a fresh run once it expires", () => {
  const onRerun = vi.fn();
  const live = withDeadline(new Date(Date.now() + 95_000).toISOString());
  const { unmount } = render(<RunStatusWidget state={live} onRerun={onRerun} />);
  expect(screen.getByRole("timer").textContent).toMatch(/Quote valid for 1:3\d/);
  expect(screen.getByRole("button", { name: "Approve & swap" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Run again/ })).toBeNull();
  unmount();
  const expired = withDeadline(new Date(Date.now() - 1_000).toISOString());
  expect(deriveRunView(expired).headline).toMatchObject({ tone: "failed", title: "Quote expired" });
  render(<RunStatusWidget state={expired} onRerun={onRerun} />);
  expect(screen.queryByRole("button", { name: "Approve & swap" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Run again with a fresh quote" }));
  expect(onRerun).toHaveBeenCalledOnce();
});

it("explains skipped HCS and swap after a review-only approval and offers a fresh run", () => {
  const reviewed = withDeadline(new Date(Date.now() - 1_000).toISOString(), {
    review: { resultDigest: "d".repeat(64), decision: "APPROVE", authorizeAudit: false, authorizeExecution: false, reviewedAt: at },
    continuation: { status: "REVIEWED", updatedAt: at, reasons: ["The owner approved review only; no swap was requested."] },
  } as unknown as Partial<State>);
  expect(deriveRunView(reviewed).headline.detail).toMatch(/skipped/);
  expect(needsFreshRun(reviewed)).toBe(true);
  render(<RunStatusWidget state={reviewed} />);
  expect(screen.getByRole("link", { name: "Start a new analysis" }).getAttribute("href")).toBe("/");
});

it("states beside Approve that AURA adds no fee to the swap", () => {
  render(<RunStatusWidget state={withDeadline(new Date(Date.now() + 95_000).toISOString())} />);
  expect(screen.getByText(/AURA adds no fee to the swap/)).toBeTruthy();
});

it("shows AURA's own economics from measured AI usage and the Hedera fees actually charged", () => {
  const state = completed({
    runCosts: { hcsMessages: 2, hcsFeeTinybars: "1321930" },
    continuation: { status: "CONFIRMED", updatedAt: at, reasons: [], receipt: { status: "CONFIRMED", network: "hedera-testnet", transactionRef: "0.0.11755482@1796563524.988800074", feeAmount: "24747188", feeUnit: "tinybar", verified: true } },
  } as unknown as Partial<State>);
  (state.result!.analysis as Record<string, unknown>).usageMetrics = { model: "gpt-4o-mini", llmCalls: 3, promptTokens: 2400, completionTokens: 600, totalTokens: 3000, estimatedCostUsd: 0.00072 };
  const economics = deriveEconomics(state)!;
  expect(economics.rows.map(row => [row.label, row.value])).toEqual([
    ["Price", "$1.00 (not collected on testnet)"],
    ["AI cost", "$0.0007 · 3 model API calls, 3,000 tokens"],
    ["Hedera records", "0.0132 HBAR · 2 messages"],
    ["Swap network fee", "0.2474 HBAR · paid by the AURA agent account"],
  ]);
  expect(economics.margin).toBe("$1.00 − 0.2606 HBAR");
  expect(deriveEconomics(completed())!.rows[1].value).toBe("not measured for this run");
  const local = completed();
  (local.result!.analysis as Record<string, unknown>).usageMetrics = { model: "gpt-4o", llmCalls: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, estimatedCostUsd: 0 };
  expect(deriveEconomics(local)!.rows[1].value).toBe("$0.00 · agents run on AURA's own server, no paid model API");
  expect(deriveEconomics({ investigationId: id, status: "RUNNING" } as State)).toBeUndefined();
});

it("compares AURA's delivered amount with the direct-swap quote, even when it is worse", () => {
  const confirmed = (actualAmountOut: string, verified = true) => completed({
    continuation: { status: "CONFIRMED", updatedAt: at, reasons: [], receipt: { status: "CONFIRMED", network: "hedera-testnet", transactionRef: "0.0.1@1.1", actualAmountOut, verified } },
  } as unknown as Partial<State>);
  expect(deriveComparison(confirmed("54936826"))).toEqual({ quoted: "55.1759 SAUCE", received: "54.9368 SAUCE", differenceBps: -43, difference: "−0.43%", aboveMinimum: true });
  expect(deriveComparison(confirmed("56000000"))).toMatchObject({ difference: "+1.49%", aboveMinimum: true });
  expect(deriveComparison(confirmed("54000000"))?.aboveMinimum).toBe(false);
  expect(deriveComparison(confirmed("54936826", false))).toBeUndefined();
  expect(deriveComparison(completed())).toBeUndefined();
});

it("pays the 0.3% swap fee from the wallet before approving, reuses it on retry, and refuses near expiry", async () => {
  const schedule = { enabled: true as const, chainId: 296 as const, recipientAccountId: "0.0.11755482", recipientEvm: "0x0000000000000000000000000000000000b35fda", analysisFeeTinybars: "100000000", swapFeeBps: 30 };
  vi.mocked(useFeeSchedule).mockReturnValue(schedule);
  vi.mocked(payFee).mockResolvedValue(`0x${"cd".repeat(32)}`);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "The fee payment was not found on Hedera Testnet yet." }), { status: 402 }));
  vi.stubGlobal("fetch", fetchMock);
  const state = withDeadline(new Date(Date.now() + 95_000).toISOString());
  (state.result!.trade.request as Record<string, unknown>).network = "hedera-testnet";
  const view = render(<RunStatusWidget state={state} />);
  expect(screen.getByText(/pay AURA's 0.3% swap fee \(0.003 HBAR\)/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Pay fee & approve swap" }));
  await screen.findByText(/Approve again to reuse the same payment/);
  expect(payFee).toHaveBeenCalledWith(schedule, 300_000n);
  expect(JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({ decision: "APPROVE", authorizeAudit: true, authorizeExecution: true, feeTx: `0x${"cd".repeat(32)}` });
  fireEvent.click(screen.getByRole("button", { name: "Pay fee & approve swap" }));
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(payFee).toHaveBeenCalledOnce();
  view.unmount(); vi.mocked(payFee).mockClear();
  render(<RunStatusWidget state={withDeadline(new Date(Date.now() + 10_000).toISOString(), { result: { ...state.result! } } as Partial<State>)} />);
  fireEvent.click(screen.getByRole("button", { name: "Pay fee & approve swap" }));
  await screen.findByText(/expires in under 20 seconds/);
  expect(payFee).not.toHaveBeenCalled();
});

it("shows fees actually collected and the margin in HBAR when the user paid", () => {
  const state = completed({
    runCosts: { hcsMessages: 2, hcsFeeTinybars: "1494112", feeRevenueTinybars: "100300000" },
    continuation: { status: "CONFIRMED", updatedAt: at, reasons: [], receipt: { status: "CONFIRMED", network: "hedera-testnet", transactionRef: "0.0.1@1.1", feeAmount: "24459430", feeUnit: "tinybar", verified: true } },
  } as unknown as Partial<State>);
  const economics = deriveEconomics(state)!;
  expect(economics.rows[0]).toEqual({ label: "Fees collected", value: "1.003 HBAR · paid from your wallet, verified on Hedera" });
  expect(economics.margin).toBe("+0.7434 HBAR");
});
