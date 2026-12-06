import "server-only";
import { randomUUID } from "node:crypto";
import { canonicalizeJson } from "@/shared/canonical";
import { ApprovedTradeIntentSchema } from "@/shared/schemas";
import type { ExecutionReceipt, UnsignedTransaction } from "@/shared/types";
import { ServiceUnavailableError } from "@/lib/errors";
import type { DecisionAuditRecord } from "../guard";
import type { StoredQuote } from "../quote-store";
import { checkUserIntent } from "./guard";
import { prepareUniswapSwap, UniswapPrepareError } from "./prepare";
import type { PreparedSwapStore } from "./prepared-store";
import { verifyUniswapReceipt } from "./receipt";

export type UniswapUserLaneDeps = {
  /** UNISWAP_API_KEY; preparation is unavailable without it. */
  apiKey?: string;
  /** SEPOLIA_RPC_URL; receipt verification is unavailable without it. */
  rpcUrl?: string;
  /** Read per call (ENABLE_TESTNET_EXECUTION). */
  executionEnabled: () => boolean;
  loadQuote: (quoteId: string) => Promise<StoredQuote | null>;
  loadDecisionAudit: (eventId: string) => Promise<DecisionAuditRecord | null>;
  prepared: Pick<PreparedSwapStore, "load" | "save">;
  fetchFn?: typeof fetch;
  clock?: () => number;
  newExecutionId?: () => string;
};

/**
 * User-signed Sepolia lane: guard against server-stored quote and verified audit, build the
 * checked Universal Router call once per intent, persist it, and verify the user's signed
 * transaction against exactly that stored calldata. AURA never signs on this lane.
 */
export function createUniswapUserLane(deps: UniswapUserLaneDeps) {
  const clock = deps.clock ?? Date.now;

  async function prepare(input: unknown, sessionAddress: string | undefined): Promise<UnsignedTransaction[]> {
    if (!deps.apiKey) throw new ServiceUnavailableError("Uniswap preparation unavailable: UNISWAP_API_KEY is not configured.");
    const parsed = ApprovedTradeIntentSchema.safeParse(input);
    if (!parsed.success) throw new UniswapPrepareError("BLOCKED", ["Intent does not match the ApprovedTradeIntent schema."]);
    const intent = parsed.data;
    const [stored, decisionAudit] = await Promise.all([deps.loadQuote(intent.quoteId), deps.loadDecisionAudit(intent.auditProofRef)]);
    const ctx = {
      now: clock(), executionEnabled: deps.executionEnabled(), sessionAddress,
      quote: stored?.quote ?? null, providerQuote: stored?.providerQuote ?? null, decisionAudit,
    };

    // A repeat (refresh, double click, retry) returns the stored transaction once the guard passes again.
    const existing = await deps.prepared.load(intent.intentId);
    if (existing) {
      const checked = checkUserIntent(intent, ctx);
      if (!checked.allowed) throw new UniswapPrepareError("BLOCKED", checked.violations);
      if (canonicalizeJson(existing.intent) !== canonicalizeJson(intent)) throw new UniswapPrepareError("BLOCKED", ["A different swap was already prepared for this intent."]);
      if (BigInt(existing.transaction.deadline) * 1000n <= BigInt(ctx.now)) throw new UniswapPrepareError("BLOCKED", ["Prepared swap deadline has passed."]);
      return [existing.transaction];
    }

    const [transaction] = await prepareUniswapSwap(intent, ctx, { apiKey: deps.apiKey, fetchFn: deps.fetchFn });
    const saved = await deps.prepared.save({ executionId: (deps.newExecutionId ?? randomUUID)(), intent, transaction });
    return [saved.transaction];
  }

  async function verify(txHash: string, intentId: string): Promise<ExecutionReceipt> {
    if (!deps.rpcUrl) throw new ServiceUnavailableError("Sepolia verification unavailable: SEPOLIA_RPC_URL is not configured.");
    const saved = await deps.prepared.load(intentId);
    if (!saved) throw new ServiceUnavailableError("No prepared swap is stored for this intent.");
    return verifyUniswapReceipt(
      { executionId: saved.executionId, intent: saved.intent, txHash, preparedCalldata: saved.transaction.calldata },
      { rpcUrl: deps.rpcUrl, fetchFn: deps.fetchFn },
    );
  }

  return { prepare, verify };
}

export type UniswapUserLane = ReturnType<typeof createUniswapUserLane>;
