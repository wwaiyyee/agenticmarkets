import { ApprovedTradeIntentSchema, SwapQuoteSchema } from "@/shared/schemas";
import type { ApprovedTradeIntent, SwapQuote } from "@/shared/types";
import type { DecisionAuditRecord } from "../guard";
import { allowlistedToken, sameAddress, UNISWAP_SEPOLIA } from "./config";
import { uniswapRouteDigest, type UniswapProviderQuote } from "./quote";

/**
 * Proposed testnet demo limits for the user-signed lane (not production safeguards). The
 * user signs with their own wallet; these bound what AURA will prepare for signature.
 */
export const USER_LANE_LIMITS = {
  maxAmountInWei: 50_000_000_000_000_000n, // 0.05 ETH
  maxSlippageBps: 100,
} as const;

export type UserGuardContext = {
  now: number;
  executionEnabled: boolean;
  /** Wallet address of the authenticated session making the request. */
  sessionAddress: string | undefined;
  /** Loaded from server storage by intent.quoteId; never from the client. */
  quote: SwapQuote | null;
  /** The exact provider quote stored with it; /swap consumes this unchanged. */
  providerQuote: UniswapProviderQuote | null;
  /** Loaded from server storage by intent.auditProofRef; never from the client. */
  decisionAudit: DecisionAuditRecord | null;
};

export type UserGuardResult =
  | { allowed: true; intent: ApprovedTradeIntent; quote: SwapQuote; providerQuote: UniswapProviderQuote }
  | { allowed: false; violations: string[] };

/**
 * Deterministic pre-preparation check for the user-signed Uniswap Sepolia lane. Every rule
 * must pass; missing input is a violation. Passing prepares a transaction for the user to
 * review and sign; it never signs or submits anything.
 */
export function checkUserIntent(input: unknown, ctx: UserGuardContext): UserGuardResult {
  const violations: string[] = [];
  const fail = (reason: string) => violations.push(reason);
  const config = UNISWAP_SEPOLIA;

  if (!ctx.executionEnabled) fail("Testnet execution is disabled.");
  const parsed = ApprovedTradeIntentSchema.safeParse(input);
  if (!parsed.success) return { allowed: false, violations: [...violations, "Intent does not match the ApprovedTradeIntent schema."] };
  const intent = parsed.data;

  if (intent.network !== config.network || intent.chainId !== config.chainId) fail("User lane is Ethereum Sepolia (chain 11155111) only.");
  if (intent.executionMode !== "USER_SIGNED") fail("Intent is not a user-signed intent.");
  if (!ctx.sessionAddress || !sameAddress(intent.actor, ctx.sessionAddress)) fail("Intent actor is not the authenticated wallet.");
  if (!sameAddress(intent.recipient, intent.actor)) fail("Recipient must be the signing wallet.");
  if (!sameAddress(intent.allowlistedRouter, config.universalRouter)) fail("Router is not the verified Universal Router.");
  if (!allowlistedToken(config.allowedTokenIn, intent.tokenIn)) fail("User lane accepts native ETH input only.");
  if (!allowlistedToken(config.allowedTokenOut, intent.tokenOut)) fail("Output token is not allowlisted.");
  if (BigInt(intent.amountIn) > USER_LANE_LIMITS.maxAmountInWei) fail("Amount exceeds the user-lane cap.");
  if (intent.slippageBps > USER_LANE_LIMITS.maxSlippageBps) fail("Slippage exceeds the user-lane maximum.");
  if (Date.parse(intent.expiresAt) <= ctx.now) fail("Intent has expired.");

  const quote = ctx.quote ? SwapQuoteSchema.safeParse(ctx.quote) : null;
  if (!quote?.success) fail("Stored quote is missing or invalid.");
  else {
    const q = quote.data;
    if (q.provenance !== "LIVE" || q.provider !== "uniswap-trading-api") fail("Quote is not a LIVE Uniswap Trading API quote.");
    if (q.quoteId !== intent.quoteId || q.routeDigest !== intent.quoteDigest) fail("Quote does not match the intent's quote reference.");
    if (q.network !== intent.network || !sameAddress(q.actor, intent.actor) || !sameAddress(q.tokenIn, intent.tokenIn) ||
        !sameAddress(q.tokenOut, intent.tokenOut) || q.amountIn !== intent.amountIn) {
      fail("Quote terms differ from the intent.");
    }
    if (Date.parse(q.expiresAt) <= ctx.now) fail("Quote has expired; a fresh quote and new approval are required.");
    if (BigInt(intent.minOut) < BigInt(q.minOut)) fail("Intent minOut is looser than the quoted minimum.");
    if (BigInt(intent.minOut) > BigInt(q.expectedOut)) fail("Intent minOut exceeds the quoted output.");
    if (!ctx.providerQuote) fail("Stored provider quote is missing.");
    else {
      let digest: string | null = null;
      try { digest = uniswapRouteDigest(q, ctx.providerQuote); } catch { /* unhashable input is a mismatch */ }
      if (digest !== q.routeDigest) fail("Stored provider quote does not match the quote digest.");
    }
  }

  const audit = ctx.decisionAudit;
  if (!audit) fail("Verified decision audit record is missing.");
  else {
    if (audit.state !== "VERIFIED" || audit.provenance !== "LIVE") fail("Decision audit record is not verified LIVE HCS evidence.");
    if (audit.eventType !== "DECISION_FINALIZED") fail("Audit reference is not a finalized decision.");
    if (audit.eventId !== intent.auditProofRef) fail("Audit record does not match the intent's audit reference.");
    if (audit.digest !== intent.decisionHash) fail("Audited decision digest does not match the intent.");
  }

  if (violations.length > 0 || !quote?.success || !ctx.providerQuote) return { allowed: false, violations };
  return { allowed: true, intent, quote: quote.data, providerQuote: ctx.providerQuote };
}
