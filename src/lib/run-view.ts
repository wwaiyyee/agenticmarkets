import { formatUnits } from "viem";
import type { z } from "zod";
import { deriveRequestStages, type RequestStage, type RequestStageStatus } from "./request-stages";
import type { FlowStage } from "./investigation-progress";
import type { TradeAnalysisStatusSchema } from "./trade-analysis-schema";
import type { AnalysisResultSchema } from "./analysis-result-schema";
import { ANALYSIS_PRICE_USD, PRICING_NOTE, SERVICE_FEE_COLLECTED, analysisPriceLabel } from "./service-fee";

/**
 * Display model for the simplified investigation page. Everything here is derived from the
 * backend state returned by GET /api/investigations/[id]; nothing is invented. Unknown values stay
 * undefined so the UI can say "not yet" instead of showing a guess.
 */
type State = z.infer<typeof TradeAnalysisStatusSchema>;
export type Report = z.infer<typeof AnalysisResultSchema.shape.marketReport>;
export type Tone = "done" | "running" | "waiting" | "failed" | "idle" | "skipped";
export type AgentRole = "market" | "security" | "liquidity" | "redteam" | "simulation" | "decision";

export function toneOf(status: RequestStageStatus | undefined): Tone {
  switch (status) {
    case "SUCCEEDED": case "PARTIAL": return "done";
    case "RUNNING": return "running";
    case "WAITING": return "waiting";
    case "FAILED": return "failed";
    case "NOT_REQUESTED": return "skipped";
    default: return "idle";
  }
}

const TOKENS: Record<string, { symbol: string; decimals: number }> = {
  HBAR: { symbol: "HBAR", decimals: 8 },
  ETH: { symbol: "ETH", decimals: 18 },
  "0.0.1183558": { symbol: "SAUCE", decimals: 6 },
  "0x1c7d4b196cb0c7b01d743fbc6116a902379c7238": { symbol: "USDC", decimals: 6 },
};
export function tokenInfo(id: string) { return TOKENS[id] ?? TOKENS[id.toLowerCase()] ?? { symbol: id, decimals: 0 }; }
/** Human amount with at most `digits` decimals, never rounded up past the raw value's precision. */
export function formatAmount(raw: string | undefined, token: string, digits = 4): string | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const { symbol, decimals } = tokenInfo(token);
  const [whole, fraction = ""] = formatUnits(BigInt(raw), decimals).split(".");
  const trimmed = fraction.slice(0, digits).replace(/0+$/, "");
  return `${Number(whole).toLocaleString("en-US")}${trimmed ? `.${trimmed}` : ""} ${symbol}`;
}

export function hashscanTx(network: string, ref: string): string {
  if (network === "ethereum-sepolia") return `https://sepolia.etherscan.io/tx/${ref}`;
  const match = /^(0\.0\.\d+)@(\d+)\.(\d+)$/.exec(ref);
  return `https://hashscan.io/testnet/transaction/${match ? `${match[1]}-${match[2]}-${match[3]}` : ref}`;
}
export const hashscanTopic = (topicId: string) => `https://hashscan.io/testnet/topic/${topicId}`;
export const hashscanAccount = (accountId: string) => `https://hashscan.io/testnet/account/${accountId}`;
/** The exact HCS message as JSON from the public testnet mirror node (consensus time, payload, running hash). */
export const mirrorMessage = (topicId: string, sequence: string) => `https://testnet.mirrornode.hedera.com/api/v1/topics/${topicId}/messages/${sequence}`;
export const etherscanAddress = (address: string) => `https://sepolia.etherscan.io/address/${address}`;
export const etherscanBlock = (block: string) => `https://sepolia.etherscan.io/block/${block}`;
export const ensProfile = (name: string) => `https://sepolia.app.ens.domains/${name}`;
/** Explorer page for a token, or undefined for the native coin. */
export function tokenLink(token: string): string | undefined {
  if (/^0\.0\.\d+$/.test(token)) return `https://hashscan.io/testnet/token/${token}`;
  if (/^0x[0-9a-fA-F]{40}$/.test(token)) return `https://sepolia.etherscan.io/token/${token}`;
  return undefined;
}
/** Payer account of a Hedera transaction ID (0.0.x@sec.nanos). */
export const payerOf = (transactionRef: string) => /^(0\.0\.\d+)@/.exec(transactionRef)?.[1];
export const shortHex = (value: string) => value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;

const TOKEN_PATTERN = "HBAR|ETH|0\\.0\\.\\d+|0x[0-9a-fA-F]{40}";
const compactUsd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 2 });
/**
 * Readable form of backend text: raw base units become token amounts, USD figures become compact,
 * internal IDs and long hashes are shortened. Meaning is unchanged; only the presentation differs.
 */
export function humanize(text: string): string {
  return text
    .replace(new RegExp(`(\\d+) raw (${TOKEN_PATTERN})`, "g"), (whole, raw: string, token: string) => formatAmount(raw, token) ?? whole)
    .replace(/ USD:? (\d+(?:\.\d+)?)/g, (_whole, value: string) => `: ${compactUsd.format(Number(value))}`)
    .replace(/(Provider quote|quote) [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "$1")
    .replace(/0x[0-9a-fA-F]{64}/g, shortHex)
    .replace(/\s+/g, " ").trim();
}
/** Up to `max` readable sentences. Splits only at a full stop followed by a capital, so IDs like 0.0.123 stay whole. */
export function keyPoints(text: string, max = 3): string[] {
  return humanize(text).split(/(?<=[.!?])\s+(?=[A-Z])/).map(point => point.trim()).filter(Boolean).slice(0, max);
}

/** "Forecast committed on HCS topic 0.0.x, sequence N" → topic and sequence, from the backend's own detail text. */
export function forecastAnchor(detail: string | undefined): { topicId: string; sequence: string } | undefined {
  const match = detail && /topic (0\.0\.\d+), sequence (\d+)/.exec(detail);
  return match ? { topicId: match[1], sequence: match[2] } : undefined;
}

export type Phase = { id: string; label: string; tone: Tone; detail?: string };
const PHASES: { id: string; label: string; stages: FlowStage[]; final: FlowStage }[] = [
  { id: "quote", label: "Quote", stages: ["discovery", "quote", "sources"], final: "sources" },
  { id: "agents", label: "Agents", stages: ["market", "security", "liquidity", "merge", "sign", "redteam", "human_review", "simulation", "decision"], final: "decision" },
  { id: "forecast", label: "Forecast", stages: ["commitment"], final: "commitment" },
  { id: "decision", label: "Decision", stages: ["policy", "review", "audit"], final: "audit" },
  { id: "swap", label: "Swap", stages: ["execution"], final: "execution" },
  { id: "score", label: "Score", stages: ["evaluation"], final: "evaluation" },
];

function phaseTone(stages: RequestStage[], final: RequestStage): Tone {
  if (stages.some(stage => stage.status === "FAILED")) return "failed";
  if (stages.some(stage => stage.status === "RUNNING")) return "running";
  const finalTone = toneOf(final.status);
  if (finalTone === "done" || finalTone === "skipped") return finalTone;
  if (stages.some(stage => stage.status === "WAITING")) return "waiting";
  if (stages.some(stage => toneOf(stage.status) === "done")) return "running";
  return "idle";
}

export type Headline = { tone: Tone; title: string; detail: string };
export type Fact = { label: string; value: string; href?: string };
/** One of the three questions AURA answers, with the evidence behind the answer. */
export type Answer = { question: string; answer: string; detail: string; tone: Tone; links: Fact[] };
export type RunView = { headline: Headline; phases: Phase[]; facts: Fact[]; answers: Answer[]; stages: Record<FlowStage, RequestStage>; overridden: boolean };

function firstReason(reasons: string[] | undefined): string | undefined {
  return reasons?.find(reason => !reason.startsWith("Overridden:") && !reason.startsWith("TESTNET DEMO OVERRIDE"));
}

/** Quote deadline (ms) of the stored result, when a quote exists. */
export function quoteDeadline(state: State): number | undefined {
  const quote = state.result?.trade?.quoteResult;
  const deadline = quote?.status === "AVAILABLE" ? Date.parse(quote.quote.expiresAt) : NaN;
  return Number.isFinite(deadline) ? deadline : undefined;
}
/** The run is over without a swap, so the only way forward is a fresh analysis. */
export function needsFreshRun(state: State, now = Date.now()): boolean {
  if (state.status === "ERROR") return true;
  if (state.status !== "COMPLETED") return false;
  const status = state.continuation?.status;
  if (!state.review) { const deadline = quoteDeadline(state); return deadline !== undefined && now >= deadline; }
  return Boolean(status) && !["QUEUED", "RUNNING", "PREPARED", "CONFIRMED"].includes(status!);
}
export const countdown = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

export function deriveRunView(state: State, now = Date.now()): RunView {
  const { stages: list, current } = deriveRequestStages(state);
  const stages = Object.fromEntries(list.map(stage => [stage.id, stage])) as Record<FlowStage, RequestStage>;
  const phases = PHASES.map(phase => ({ id: phase.id, label: phase.label, tone: phaseTone(phase.stages.map(id => stages[id]), stages[phase.final]), detail: stages[phase.final].detail }));
  const trade = state.result?.trade, quote = trade?.quoteResult.status === "AVAILABLE" ? trade.quoteResult.quote : undefined;
  const continuation = state.continuation, decision = continuation?.decision;
  const overridden = Boolean(decision?.policyVersion.includes("testnet-demo-override"));
  const received = continuation?.receipt?.actualAmountOut ?? (continuation?.status === "CONFIRMED" ? quote?.expectedOut : undefined);

  let headline: Headline;
  if (state.status === "ERROR") headline = { tone: "failed", title: "Analysis stopped", detail: state.error ?? "No swap was submitted." };
  else if (state.status === "RUNNING") headline = { tone: "running", title: "Agents are analysing your swap", detail: current ? `${current.label}: ${current.detail}` : "Starting…" };
  else if (!continuation && !state.review && needsFreshRun(state, now)) headline = { tone: "failed", title: "Quote expired", detail: "This result can no longer be approved. Run the analysis again for a fresh quote." };
  else if (!continuation) headline = state.review ? { tone: "running", title: "Starting approval…", detail: "Your decision is being processed." }
    : { tone: "waiting", title: "Your approval is needed", detail: `Policy verdict: ${state.result?.analysis.policy.analysisRecommendation ?? state.result?.analysis.policy.decision ?? "unknown"}. Review the result below, then approve or decline.` };
  else switch (continuation.status) {
    case "QUEUED": case "RUNNING": headline = { tone: "running", title: "Executing", detail: stages.audit.status === "SUCCEEDED" ? "Decision recorded on Hedera. Swapping now…" : "Recording the decision on Hedera Consensus Service…" }; break;
    case "PREPARED": headline = { tone: "waiting", title: "Sign the swap in MetaMask", detail: "The guarded transaction is ready for your signature." }; break;
    case "CONFIRMED": headline = { tone: "done", title: "Swap confirmed", detail: received && quote ? `You received ${formatAmount(received, quote.tokenOut)}.` : "The swap receipt was verified." }; break;
    case "DECLINED": case "REVIEWED": headline = { tone: "skipped", title: "No swap requested", detail: continuation.status === "DECLINED" ? "You declined this result." : "You approved without allowing the Hedera record and swap, so both were skipped." }; break;
    default: headline = { tone: continuation.status === "FAILED" ? "failed" : "waiting", title: "Swap not executed", detail: firstReason(continuation.reasons) ?? "A safety check did not pass." };
  }

  const facts: Fact[] = [];
  if (trade) facts.push({ label: "You pay", value: formatAmount(trade.request.amountIn, trade.request.tokenIn) ?? trade.request.amountIn });
  if (trade) facts.push({ label: "AURA analysis fee", value: `${analysisPriceLabel}${PRICING_NOTE ? ` · ${PRICING_NOTE}` : ""}` });
  if (quote) facts.push({ label: continuation?.status === "CONFIRMED" ? "You received" : "You get (quoted)", value: `${formatAmount(received ?? quote.expectedOut, quote.tokenOut)}${continuation?.status === "CONFIRMED" ? "" : ` · min ${formatAmount(quote.minOut, quote.tokenOut)}`}` });
  if (continuation?.auditReceipt) facts.push({ label: "Decision on HCS", value: `#${continuation.auditReceipt.sequenceNumber}`, href: hashscanTx("hedera-testnet", continuation.auditReceipt.transactionId) });
  if (continuation?.receipt) facts.push({ label: "Swap transaction", value: continuation.receipt.status, href: hashscanTx(continuation.receipt.network, continuation.receipt.transactionRef) });
  return { headline, phases, facts, answers: deriveAnswers(state, stages, overridden), stages, overridden };
}

const VERDICT: Record<string, { answer: string; tone: Tone }> = {
  LOW_RISK: { answer: "Yes, low risk", tone: "done" },
  REVIEW: { answer: "Only with your review", tone: "waiting" },
  REJECT: { answer: "No", tone: "failed" },
};
/**
 * The three questions AURA answers: should I trade, under what conditions, and can I trust the answer.
 * Every answer is derived from the stored result; nothing is shown before the analysis has it.
 */
function deriveAnswers(state: State, stages: Record<FlowStage, RequestStage>, overridden: boolean): Answer[] {
  const analysis = state.result?.analysis, trade = state.result?.trade;
  if (!analysis || !trade) return [];
  const policy = analysis.policy, verdict = policy.analysisRecommendation ?? policy.decision;
  const quote = trade.quoteResult.status === "AVAILABLE" ? trade.quoteResult.quote : undefined;
  const open = (state.telemetry ?? state.result?.telemetry)?.redTeamChallenges?.filter(challenge => challenge.resolutionStatus !== "ADDRESSED").length ?? 0;
  const signed = Object.values(analysis.reportIdentities ?? {}).filter(identity => identity?.status === "VERIFIED").length;
  const forecast = forecastAnchor(stages.commitment.detail), audit = state.continuation?.auditReceipt;
  const links: Fact[] = [];
  if (forecast) links.push({ label: "Forecast", value: `HCS #${forecast.sequence}`, href: hashscanTopic(forecast.topicId) });
  if (audit) links.push({ label: "Decision", value: `HCS #${audit.sequenceNumber}`, href: hashscanTx("hedera-testnet", audit.transactionId) });
  links.push({ label: "Agent track records", value: "/agents", href: "/agents" });
  return [
    { question: "Should I trade?", answer: VERDICT[verdict]?.answer ?? verdict, tone: VERDICT[verdict]?.tone ?? "waiting",
      detail: `Weighted risk ${policy.score === undefined ? "unknown" : `${Math.round(policy.score)}/100`}${open ? ` · ${open} open red-team challenge${open > 1 ? "s" : ""}` : ""}${overridden ? " · executed under the testnet demo override" : ""}.`, links: [] },
    { question: "Under what conditions?", answer: quote ? `At least ${formatAmount(quote.minOut, quote.tokenOut)}` : "No live quote", tone: quote ? "done" : "failed",
      detail: `Slippage at most ${(trade.request.slippageBps / 100).toFixed(2).replace(/\.?0+$/, "")}%, before the quote expires, and only after the decision is recorded on Hedera and every guard passes.`, links: [] },
    { question: "Can I trust it?", answer: `${signed} of 6 reports signed`, tone: signed === 6 ? "done" : signed ? "waiting" : "failed",
      detail: "Each report is signed by an ENS-named agent; the forecast is committed on Hedera before the outcome and scored afterwards.", links },
  ];
}

const usd = (value: number) => `$${value < 0.01 && value > 0 ? value.toFixed(4) : value.toFixed(2)}`;
export type Economics = { rows: Fact[]; margin: string; note: string };
/**
 * AURA's own economics for one run: the listed price against what the run measurably cost.
 * AI cost is the measured token usage at the model's list price; network costs are the fees Hedera
 * actually charged, kept in HBAR (no exchange rate is assumed). Undefined until the run completes.
 */
export function deriveEconomics(state: State): Economics | undefined {
  const analysis = state.result?.analysis;
  if (state.status !== "COMPLETED" || !analysis) return undefined;
  const usage = analysis.usageMetrics, costs = state.runCosts, receipt = state.continuation?.receipt;
  const swapFee = receipt && receipt.network === "hedera-testnet" && receipt.feeUnit === "tinybar" && receipt.feeAmount && /^\d+$/.test(receipt.feeAmount) ? BigInt(receipt.feeAmount) : 0n;
  const hcsFee = costs ? BigInt(costs.hcsFeeTinybars) : 0n, hbar = hcsFee + swapFee;
  const revenue = costs?.feeRevenueTinybars ? BigInt(costs.feeRevenueTinybars) : 0n;
  const rows: Fact[] = [revenue > 0n
    ? { label: "Fees collected", value: `${formatAmount(revenue.toString(), "HBAR", 4)} · paid from your wallet, verified on Hedera` }
    : { label: "Price", value: `${analysisPriceLabel}${SERVICE_FEE_COLLECTED ? "" : " (not collected on testnet)"}` }];
  // The agents run on AURA's own server (statistical forecaster and rule-based analysts); a paid model API is optional.
  rows.push(usage && usage.llmCalls > 0
    ? { label: "AI cost", value: `${usd(usage.estimatedCostUsd)} · ${usage.llmCalls} model API call${usage.llmCalls === 1 ? "" : "s"}, ${usage.totalTokens.toLocaleString("en-US")} tokens` }
    : { label: "AI cost", value: usage ? "$0.00 · agents run on AURA's own server, no paid model API" : "not measured for this run" });
  rows.push({ label: "Hedera records", value: costs ? `${formatAmount(costs.hcsFeeTinybars, "HBAR", 4) ?? "0 HBAR"} · ${costs.hcsMessages} message${costs.hcsMessages === 1 ? "" : "s"}` : "not available" });
  if (swapFee > 0n) rows.push({ label: "Swap network fee", value: `${formatAmount(swapFee.toString(), "HBAR", 4)} · paid by the AURA agent account` });
  const aiUsd = usage?.estimatedCostUsd ?? 0;
  if (revenue > 0n) {
    const net = revenue - hbar, sign = net < 0n ? "−" : "+";
    const margin = `${sign}${formatAmount((net < 0n ? -net : net).toString(), "HBAR", 4)}${aiUsd > 0 ? ` − ${usd(aiUsd)}` : ""}`;
    return { rows, margin, note: "Measured from this run: fees from verified wallet payments, costs from fees Hedera charged." };
  }
  const margin = `${usd(Number(ANALYSIS_PRICE_USD) - aiUsd)}${hbar > 0n ? ` − ${formatAmount(hbar.toString(), "HBAR", 4)}` : ""}`;
  return { rows, margin, note: SERVICE_FEE_COLLECTED ? "Measured from this run." : "Measured from this run; the price is shown but not collected on testnet." };
}

export type Comparison = { quoted: string; received: string; differenceBps: number; difference: string; aboveMinimum: boolean };
/**
 * Direct swap vs AURA for an executed swap: the quote taken at request time is what a direct swap on
 * the same route would have returned then; the receipt is what AURA's guarded swap actually delivered.
 * Exact integer math in raw units; undefined unless a verified receipt reports the amount received.
 */
export function deriveComparison(state: State): Comparison | undefined {
  const trade = state.result?.trade, receipt = state.continuation?.receipt;
  const quote = trade?.quoteResult.status === "AVAILABLE" ? trade.quoteResult.quote : undefined;
  if (!quote || state.continuation?.status !== "CONFIRMED" || !receipt?.verified || !receipt.actualAmountOut || !/^\d+$/.test(receipt.actualAmountOut) || !/^[1-9]\d*$/.test(quote.expectedOut)) return undefined;
  const expected = BigInt(quote.expectedOut), actual = BigInt(receipt.actualAmountOut);
  const differenceBps = Number(((actual - expected) * 10_000n) / expected);
  return {
    quoted: formatAmount(quote.expectedOut, quote.tokenOut) ?? quote.expectedOut,
    received: formatAmount(receipt.actualAmountOut, quote.tokenOut) ?? receipt.actualAmountOut,
    differenceBps, difference: `${differenceBps > 0 ? "+" : differenceBps < 0 ? "−" : ""}${(Math.abs(differenceBps) / 100).toFixed(2)}%`,
    aboveMinimum: actual >= BigInt(quote.minOut),
  };
}

/** Reports for the agent graph: the saved result when complete, live telemetry while running. */
export function agentReports(state: State): Partial<Record<AgentRole, Report>> {
  const analysis = state.result?.analysis;
  if (analysis) return { market: analysis.marketReport, security: analysis.securityReport, liquidity: analysis.liquidityReport, redteam: analysis.redteamReport, simulation: analysis.simulationReport, decision: analysis.decisionReport };
  return (state.telemetry ?? state.result?.telemetry)?.reports ?? {};
}

/** First one or two sentences, so the detail panel stays readable. */
export function summarize(text: string, max = 280): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const sentences = clean.match(/[^.!?]+[.!?]+/g) ?? [clean];
  let out = "";
  for (const sentence of sentences) { if ((out + sentence).length > max) break; out += sentence; }
  return (out || clean.slice(0, max)).trim() + (out.length < clean.length ? " …" : "");
}
