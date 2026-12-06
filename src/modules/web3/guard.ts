import { ApprovedTradeIntentSchema, SwapQuoteSchema } from "@/shared/schemas";
import type { ApprovedTradeIntent, CommitmentReceipt, SwapQuote } from "@/shared/types";
import { AGENT_LIMIT_DEFAULTS, type AgentLaneLimits } from "./agent-limits";
import { SAUCERSWAP_TESTNET } from "./saucerswap/config";

/**
 * Default demo caps from IMPLEMENTATION.md section 9 (testnet defaults, not production
 * safeguards): 5 HBAR per swap, 20 HBAR per UTC day, 100 bps slippage, HBAR input only.
 * Operators can configure other values within ceilings; see agent-limits.ts.
 */
export const AGENT_LANE_LIMITS = AGENT_LIMIT_DEFAULTS;

/** The verified HCS record the intent's auditProofRef points to, as loaded server-side. */
export type DecisionAuditRecord = Pick<CommitmentReceipt, "eventId" | "eventType" | "state" | "provenance"> & { digest: string };

export type AgentGuardContext = {
  now: number;
  executionEnabled: boolean;
  autonomousEnabled: boolean;
  killSwitch: boolean;
  tradingAccountId: string | undefined;
  /** Loaded from server storage by intent.quoteId; never from the client. */
  quote: SwapQuote | null;
  /** Loaded from server storage by intent.auditProofRef; never from the client. */
  decisionAudit: DecisionAuditRecord | null;
  /** Configured lane limits; defaults to AGENT_LANE_LIMITS. */
  limits?: AgentLaneLimits;
};

export type GuardResult = { allowed: true; intent: ApprovedTradeIntent } | { allowed: false; violations: string[] };

/**
 * Deterministic pre-signing check for the autonomous SaucerSwap lane. Every rule must
 * pass; any missing input is a violation, so the guard can only fail closed. Passing
 * does not reserve budget or sign anything; the execution step does that atomically.
 */
export function checkAgentIntent(input: unknown, ctx: AgentGuardContext): GuardResult {
  const violations: string[] = [];
  const fail = (reason: string) => violations.push(reason);
  const limits = ctx.limits ?? AGENT_LANE_LIMITS;

  if (!ctx.executionEnabled || !ctx.autonomousEnabled) fail("Testnet and autonomous execution must both be enabled.");
  if (ctx.killSwitch || limits.killSwitch) fail("Autonomous execution kill switch is active.");

  const parsed = ApprovedTradeIntentSchema.safeParse(input);
  if (!parsed.success) return { allowed: false, violations: [...violations, "Intent does not match the ApprovedTradeIntent schema."] };
  const intent = parsed.data;

  if (intent.network !== "hedera-testnet" || intent.chainId !== 296) fail("Autonomous lane is Hedera Testnet (chain 296) only.");
  if (intent.executionMode !== "AGENT_AUTONOMOUS") fail("Intent is not an autonomous-mode intent.");
  if (!ctx.tradingAccountId) fail("No separate trading account is configured.");
  else {
    if (intent.actor !== ctx.tradingAccountId) fail("Intent actor is not the configured trading account.");
    if (intent.recipient !== ctx.tradingAccountId) fail("Recipient must be the fixed trading account.");
  }
  if (intent.allowlistedRouter !== SAUCERSWAP_TESTNET.routerV1) fail("Router is not the verified SaucerSwap V1 Testnet router.");
  if (intent.tokenIn !== "HBAR") fail("Autonomous lane accepts HBAR input only.");
  if (!(SAUCERSWAP_TESTNET.allowedTokenOut as readonly string[]).includes(intent.tokenOut)) fail("Output token is not allowlisted.");
  if (BigInt(intent.amountIn) > limits.maxAmountInTinybars) fail("Amount exceeds the per-swap cap.");
  if (intent.slippageBps > limits.maxSlippageBps) fail("Slippage exceeds the lane maximum.");
  if (Date.parse(intent.expiresAt) <= ctx.now) fail("Intent has expired.");

  const quote = ctx.quote ? SwapQuoteSchema.safeParse(ctx.quote) : null;
  if (!quote?.success) fail("Stored quote is missing or invalid.");
  else {
    const q = quote.data;
    if (q.provenance !== "LIVE") fail("Quote is not LIVE.");
    if (q.quoteId !== intent.quoteId || q.routeDigest !== intent.quoteDigest) fail("Quote does not match the intent's quote reference.");
    if (q.network !== intent.network || q.actor !== intent.actor || q.tokenIn !== intent.tokenIn || q.tokenOut !== intent.tokenOut || q.amountIn !== intent.amountIn) {
      fail("Quote terms differ from the intent.");
    }
    if (Date.parse(q.expiresAt) <= ctx.now) fail("Quote has expired; a fresh quote and new approval are required.");
    // minOut may only be at least as strict as the quoted floor, never relaxed.
    if (BigInt(intent.minOut) < BigInt(q.minOut)) fail("Intent minOut is looser than the quoted minimum.");
    if (BigInt(intent.minOut) > BigInt(q.expectedOut)) fail("Intent minOut exceeds the quoted output.");
  }

  const audit = ctx.decisionAudit;
  if (!audit) fail("Verified decision audit record is missing.");
  else {
    if (audit.state !== "VERIFIED" || audit.provenance !== "LIVE") fail("Decision audit record is not verified LIVE HCS evidence.");
    if (audit.eventType !== "DECISION_FINALIZED") fail("Audit reference is not a finalized decision.");
    if (audit.eventId !== intent.auditProofRef) fail("Audit record does not match the intent's audit reference.");
    if (audit.digest !== intent.decisionHash) fail("Audited decision digest does not match the intent.");
  }

  return violations.length === 0 ? { allowed: true, intent } : { allowed: false, violations };
}
