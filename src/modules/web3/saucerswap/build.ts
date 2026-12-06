import { ContractExecuteTransaction, Hbar } from "@hiero-ledger/sdk";
import { encodeFunctionData, hexToBytes, parseAbi } from "viem";
import { z } from "zod";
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

/** Prepare the native SDK call for inspection. Signing and reservation belong to the executor. */
export async function buildSaucerSwap(input: unknown, ctx: AgentGuardContext, fetchFn = fetch, clock = Date.now) {
  const checked = checkAgentIntent(input, { ...ctx, now: clock() });
  if (!checked.allowed) throw new Error(checked.violations.join(" "));
  const intent = checked.intent;
  if (ctx.quote?.provider !== "saucerswap-v1") throw new Error("Expected a stored SaucerSwap V1 quote");
  entityToEvmAddress(intent.actor); // Require a numeric native ID before forming the mirror path.
  const accountPath = HCS_TESTNET_MIRROR + "/api/v1/accounts/" + intent.actor;
  async function read(url: string): Promise<unknown> {
    const res = await fetchFn(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error("Trading account lookup unavailable");
    return res.json();
  }
  const [accountBody, tokenBody] = await Promise.all([
    read(accountPath + "?transactions=false"), read(accountPath + "/tokens?token.id=" + intent.tokenOut),
  ]);
  const account = Account.parse(accountBody);
  const association = Associations.parse(tokenBody).tokens[0];
  if (account.account !== intent.actor || association.token_id !== intent.tokenOut ||
      /^0x0{40}$/i.test(account.evm_address)) throw new Error("Trading account or token association mismatch");
  const deadline = Math.floor(Math.min(Date.parse(intent.expiresAt), Date.parse(ctx.quote.expiresAt)) / 1000);
  if (deadline * 1000 <= clock()) throw new Error("Swap expired during preparation");
  const calldata = encodeFunctionData({ abi, functionName: "swapExactETHForTokens", args: [
    BigInt(intent.minOut), [entityToEvmAddress(SAUCERSWAP_TESTNET.whbarToken), entityToEvmAddress(intent.tokenOut)],
    account.evm_address as `0x${string}`, BigInt(deadline),
  ] });
  return new ContractExecuteTransaction().setContractId(SAUCERSWAP_TESTNET.routerV1)
    .setFunctionParameters(hexToBytes(calldata)).setPayableAmount(Hbar.fromTinybars(intent.amountIn))
    .setMaxAttempts(1).setRegenerateTransactionId(false);
}
