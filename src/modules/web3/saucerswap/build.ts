import { ContractExecuteTransaction, Hbar } from "@hiero-ledger/sdk";
import { encodeFunctionData, hexToBytes, parseAbi } from "viem";
import { z } from "zod";
import { AGENT_LIMIT_DEFAULTS, type AgentLaneLimits } from "../agent-limits";
import { checkAgentIntent, type AgentGuardContext } from "../guard";
import { HCS_TESTNET_MIRROR } from "../hedera/mirror";
import { entityToEvmAddress, SAUCERSWAP_TESTNET } from "./config";

const abi = parseAbi(["function swapExactETHForTokens(uint256,address[],address,uint256) payable returns (uint256[])"]);
const Account = z.object({
  account: z.string(), deleted: z.literal(false),
  evm_address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
});
const Associations = z.object({
  tokens: z.array(z.object({ token_id: z.string(), freeze_status: z.enum(["UNFROZEN", "NOT_APPLICABLE"]),
    kyc_status: z.enum(["GRANTED", "NOT_APPLICABLE"]) })).length(1),
});

export type SaucerSwapCallTerms = {
  actor: string;
  tokenOut: string;
  amountIn: string;
  minOut: string;
  /** Epoch ms; the router deadline is the earlier of intent and quote expiry. */
  latestDeadlineMs: number;
  limits?: AgentLaneLimits;
};

export type PreparedSaucerSwapCall = {
  transaction: ContractExecuteTransaction;
  /** Trading account EVM alias used as the swap recipient and stored in the reservation. */
  tradingAddress: `0x${string}`;
  deadline: number;
};

/**
 * Build the unsigned native router call for already-authorized terms. It checks the trading
 * account and its output-token association on the mirror, and sets gas, maximum fee, a
 * single attempt and no transaction-ID regeneration. It authorizes nothing: callers must
 * run the guard first (buildSaucerSwap, the executor) or be an approved operator smoke test.
 */
export async function prepareSaucerSwapCall(terms: SaucerSwapCallTerms, fetchFn = fetch, clock = Date.now): Promise<PreparedSaucerSwapCall> {
  const limits = terms.limits ?? AGENT_LIMIT_DEFAULTS;
  entityToEvmAddress(terms.actor); // Require a numeric native ID before forming the mirror path.
  const accountPath = HCS_TESTNET_MIRROR + "/api/v1/accounts/" + terms.actor;
  async function read(url: string): Promise<unknown> {
    const res = await fetchFn(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error("Trading account lookup unavailable");
    return res.json();
  }
  const [accountBody, tokenBody] = await Promise.all([
    read(accountPath + "?transactions=false"), read(accountPath + "/tokens?token.id=" + terms.tokenOut),
  ]);
  const account = Account.parse(accountBody);
  const association = Associations.parse(tokenBody).tokens[0];
  if (account.account !== terms.actor || association.token_id !== terms.tokenOut ||
      /^0x0{40}$/i.test(account.evm_address)) throw new Error("Trading account or token association mismatch");
  const deadline = Math.floor(terms.latestDeadlineMs / 1000);
  if (deadline * 1000 <= clock()) throw new Error("Swap expired during preparation");
  const tradingAddress = account.evm_address.toLowerCase() as `0x${string}`;
  const calldata = encodeFunctionData({ abi, functionName: "swapExactETHForTokens", args: [
    BigInt(terms.minOut), [entityToEvmAddress(SAUCERSWAP_TESTNET.whbarToken), entityToEvmAddress(terms.tokenOut)],
    tradingAddress, BigInt(deadline),
  ] });
  const transaction = new ContractExecuteTransaction().setContractId(SAUCERSWAP_TESTNET.routerV1)
    .setGas(limits.gasLimit).setMaxTransactionFee(Hbar.fromTinybars(limits.maxTxFeeTinybars.toString()))
    .setFunctionParameters(hexToBytes(calldata)).setPayableAmount(Hbar.fromTinybars(terms.amountIn))
    .setMaxAttempts(1).setRegenerateTransactionId(false);
  return { transaction, tradingAddress, deadline };
}

/** Guard, then prepare the native SDK call for inspection. Signing and reservation belong to the executor. */
export async function buildSaucerSwap(input: unknown, ctx: AgentGuardContext, fetchFn = fetch, clock = Date.now) {
  const checked = checkAgentIntent(input, { ...ctx, now: clock() });
  if (!checked.allowed) throw new Error(checked.violations.join(" "));
  const intent = checked.intent;
  if (ctx.quote?.provider !== "saucerswap-v1") throw new Error("Expected a stored SaucerSwap V1 quote");
  const prepared = await prepareSaucerSwapCall({
    actor: intent.actor, tokenOut: intent.tokenOut, amountIn: intent.amountIn, minOut: intent.minOut,
    latestDeadlineMs: Math.min(Date.parse(intent.expiresAt), Date.parse(ctx.quote.expiresAt)), limits: ctx.limits,
  }, fetchFn, clock);
  return prepared.transaction;
}
