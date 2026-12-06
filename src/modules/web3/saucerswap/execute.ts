import "server-only";
import { randomUUID } from "node:crypto";
import { AccountId, Client, PrivateKey, TransactionId, type ContractExecuteTransaction } from "@hiero-ledger/sdk";
import { ApprovedTradeIntentSchema } from "@/shared/schemas";
import type { ExecutionReceipt, SwapQuote } from "@/shared/types";
import type { AgentLaneLimits } from "../agent-limits";
import { checkAgentIntent, type DecisionAuditRecord } from "../guard";
import type { DailyBudgetStore } from "./budget-store";
import { prepareSaucerSwapCall } from "./build";
import { parseSwapReservation, reconcileSaucerSwap, type SwapReservation } from "./receipt";

export class AgentExecutionError extends Error {
  readonly code: "BLOCKED" | "BUDGET_EXCEEDED";
  readonly violations: string[];
  constructor(code: AgentExecutionError["code"], violations: string[] = []) {
    super(code === "BLOCKED" ? "Autonomous swap blocked by the guard" : "Autonomous daily budget exceeded");
    this.name = "AgentExecutionError";
    this.code = code;
    this.violations = violations;
  }
}

/** Signs and submits exactly once; the transaction ID is chosen (and persisted) before signing. */
export type SaucerSwapSigner = {
  newTransactionId(): string;
  /** One submission, no SDK retries. Throws when the outcome is uncertain; callers reconcile by ID. */
  submit(transaction: ContractExecuteTransaction, transactionId: string): Promise<void>;
};

/** Native SDK signer for the separate trading account. The key never leaves this closure or logs. */
export function createSdkSaucerSwapSigner(params: { tradingAccountId: string; privateKey: string }): SaucerSwapSigner {
  let key: PrivateKey;
  try {
    key = PrivateKey.fromStringECDSA(params.privateKey.trim().replace(/^0x/, ""));
  } catch {
    throw new Error("HEDERA_AGENT_PRIVATE_KEY is not a valid ECDSA key");
  }
  const account = AccountId.fromString(params.tradingAccountId);
  return {
    newTransactionId: () => TransactionId.generate(account).toString(),
    async submit(transaction, transactionId) {
      const client = Client.forTestnet().setMaxAttempts(1).setMaxNodesPerTransaction(1);
      try {
        transaction.setTransactionId(TransactionId.fromString(transactionId)).freezeWith(client);
        await (await transaction.sign(key)).execute(client);
      } finally {
        client.close();
      }
    },
  };
}

export type SaucerSwapExecutorDeps = {
  tradingAccountId: string;
  limits: AgentLaneLimits;
  /** Read per call so an operator can disable execution without a restart. */
  flags: () => { executionEnabled: boolean; autonomousEnabled: boolean };
  loadQuote: (quoteId: string) => Promise<SwapQuote | null>;
  loadDecisionAudit: (eventId: string) => Promise<DecisionAuditRecord | null>;
  reservations: {
    reserve(reservation: SwapReservation): Promise<"RESERVED" | "ALREADY_RESERVED">;
    load(intentId: string): Promise<SwapReservation | null>;
  };
  budget: Pick<DailyBudgetStore, "reserve">;
  signer: SaucerSwapSigner;
  fetchFn?: typeof fetch;
  clock?: () => number;
  sleep?: (ms: number) => Promise<void>;
  reconcileDelaysMs?: number[];
  newExecutionId?: () => string;
};

/**
 * Autonomous SaucerSwap execution: guard → mirror checks → atomic daily budget → durable
 * reservation (with the transaction ID) → one signed submission → mirror reconciliation.
 * An intent that already has a reservation is only ever reconciled, never resubmitted, so a
 * retry after a crash or timeout cannot create a second swap.
 */
export function createSaucerSwapExecutor(deps: SaucerSwapExecutorDeps) {
  const fetchFn = deps.fetchFn ?? fetch;
  const clock = deps.clock ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const delays = deps.reconcileDelaysMs ?? [2_000, 3_000, 5_000, 8_000];

  async function reconcile(saved: SwapReservation): Promise<ExecutionReceipt> {
    let receipt = await reconcileSaucerSwap(saved, fetchFn);
    for (const delay of delays) {
      if (receipt.status !== "UNKNOWN") break;
      await sleep(delay);
      receipt = await reconcileSaucerSwap(saved, fetchFn);
    }
    return receipt;
  }

  async function execute(input: unknown): Promise<ExecutionReceipt> {
    const parsed = ApprovedTradeIntentSchema.safeParse(input);
    if (!parsed.success) throw new AgentExecutionError("BLOCKED", ["Intent does not match the ApprovedTradeIntent schema."]);
    const intent = parsed.data;

    const existing = await deps.reservations.load(intent.intentId);
    if (existing) return reconcile(existing);

    const [quote, decisionAudit] = await Promise.all([deps.loadQuote(intent.quoteId), deps.loadDecisionAudit(intent.auditProofRef)]);
    const flags = deps.flags();
    const checked = checkAgentIntent(intent, {
      now: clock(), executionEnabled: flags.executionEnabled, autonomousEnabled: flags.autonomousEnabled, killSwitch: deps.limits.killSwitch,
      tradingAccountId: deps.tradingAccountId, quote, decisionAudit, limits: deps.limits,
    });
    if (!checked.allowed) throw new AgentExecutionError("BLOCKED", checked.violations);
    if (!quote || quote.provider !== "saucerswap-v1") throw new AgentExecutionError("BLOCKED", ["Stored quote is not a SaucerSwap V1 quote."]);

    const prepared = await prepareSaucerSwapCall({
      actor: intent.actor, tokenOut: intent.tokenOut, amountIn: intent.amountIn, minOut: intent.minOut,
      latestDeadlineMs: Math.min(Date.parse(intent.expiresAt), Date.parse(quote.expiresAt)), limits: deps.limits,
    }, fetchFn, clock);

    const budget = await deps.budget.reserve({
      account: deps.tradingAccountId, intentId: intent.intentId, amountTinybars: BigInt(intent.amountIn) + deps.limits.maxTxFeeTinybars,
      limitTinybars: deps.limits.dailyLimitTinybars, now: new Date(clock()),
    });
    if (budget === "EXCEEDED") throw new AgentExecutionError("BUDGET_EXCEEDED");

    if (prepared.deadline * 1000 <= clock()) throw new AgentExecutionError("BLOCKED", ["Swap deadline passed before signing."]);
    const reservation = parseSwapReservation({
      executionId: (deps.newExecutionId ?? randomUUID)(), transactionId: deps.signer.newTransactionId(),
      tradingAddress: prepared.tradingAddress, intent, quote,
    });
    const claim = await deps.reservations.reserve(reservation);
    if (claim === "ALREADY_RESERVED") {
      const saved = await deps.reservations.load(intent.intentId);
      if (!saved) throw new Error("Reservation claim lost");
      return reconcile(saved);
    }

    try {
      await deps.signer.submit(prepared.transaction, reservation.transactionId);
    } catch {
      // Uncertain outcome (timeout, node error, precheck): never resubmit; the mirror decides.
    }
    return reconcile(reservation);
  }

  /** Read-only reconciliation of an intent's existing reservation. */
  async function reconcileIntent(intentId: string): Promise<ExecutionReceipt | null> {
    const saved = await deps.reservations.load(intentId);
    return saved ? reconcileSaucerSwap(saved, fetchFn) : null;
  }

  return { execute, reconcileIntent };
}

export type SaucerSwapExecutor = ReturnType<typeof createSaucerSwapExecutor>;
