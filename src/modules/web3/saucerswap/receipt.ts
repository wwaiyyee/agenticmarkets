import { encodeFunctionData, pad, parseAbi, toEventSelector, zeroAddress } from "viem";
import { z } from "zod";
import { ApprovedTradeIntentSchema, SwapQuoteSchema } from "@/shared/schemas";
import { HCS_TESTNET_MIRROR } from "../hedera/mirror";
import { entityToEvmAddress, SAUCERSWAP_TESTNET } from "./config";

const address = z.string().regex(/^0x[0-9a-f]{40}$/i).transform(v => v.toLowerCase() as `0x${string}`);
const timestamp = z.string().regex(/^\d{1,19}\.\d{9}$/);
const safeAmount = z.number().int().nonnegative().safe();
const logSchema = z.object({ address, index: safeAmount, topics: z.array(z.string()), data: z.string() });
const resultSchema = z.object({
  result: z.string(), status: z.string(), timestamp, contract_id: z.string(), from: address, to: address,
  amount: safeAmount, function_parameters: z.string(), logs: z.array(logSchema),
});
const txSchema = z.object({ transactions: z.array(z.object({
  name: z.string(), transaction_id: z.string(), nonce: z.number(), scheduled: z.boolean(), result: z.string(),
  consensus_timestamp: timestamp, charged_tx_fee: safeAmount, entity_id: z.string().nullable(),
})) });
const transfer = toEventSelector("Transfer(address,address,uint256)");
const abi = parseAbi(["function swapExactETHForTokens(uint256,address[],address,uint256) payable returns (uint256[])"]);

/** All expectations come from a server-side execution reservation and its original quote. */
const reservation = z.object({
  executionId: z.string().min(1), transactionId: z.string().regex(/^0\.0\.[1-9]\d{0,18}@\d{1,19}\.\d{9}$/),
  tradingAddress: address, intent: ApprovedTradeIntentSchema, quote: SwapQuoteSchema,
});

export type SwapReservation = z.input<typeof reservation>;

export function parseSwapReservation(input: unknown) {
  const parsed = reservation.parse(input);
  const { transactionId, tradingAddress, intent, quote } = parsed;
  const [payer] = transactionId.split("@");
  if (tradingAddress === zeroAddress || intent.network !== "hedera-testnet" || intent.chainId !== 296 ||
      intent.executionMode !== "AGENT_AUTONOMOUS" || intent.actor !== payer || intent.recipient !== payer ||
      intent.allowlistedRouter !== SAUCERSWAP_TESTNET.routerV1 || intent.tokenIn !== "HBAR" ||
      !SAUCERSWAP_TESTNET.allowedTokenOut.some(token => token === intent.tokenOut) ||
      quote.provenance !== "LIVE" || quote.provider !== "saucerswap-v1" || quote.network !== intent.network ||
      quote.quoteId !== intent.quoteId || quote.routeDigest !== intent.quoteDigest || quote.actor !== payer ||
      quote.tokenIn !== intent.tokenIn || quote.tokenOut !== intent.tokenOut || quote.amountIn !== intent.amountIn ||
      BigInt(intent.minOut) < BigInt(quote.minOut) || BigInt(intent.minOut) > BigInt(quote.expectedOut)) throw new Error("Invalid stored swap expectations");
  return parsed;
}

export async function reconcileSaucerSwap(input: SwapReservation, fetchFn = fetch) {
  const { executionId, transactionId, tradingAddress, intent, quote } = parseSwapReservation(input);
  const [payer, start] = transactionId.split("@");
  const id = payer + "-" + start.replace(".", "-");
  const base = { provenance: "LIVE" as const, executionId, intentId: intent.intentId, network: intent.network, transactionRef: transactionId,
    sender: payer, recipient: payer };
  const unknown = { ...base, status: "UNKNOWN" as const, verified: false };
  async function read(path: string): Promise<unknown> {
    const res = await fetchFn(HCS_TESTNET_MIRROR + "/api/v1/" + path, { redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (res.status !== 200) throw new Error("Incomplete mirror response");
    return res.json();
  }
  try {
    const records = txSchema.parse(await read("transactions/" + id + "?nonce=0&scheduled=false")).transactions;
    if (records.some(row => row.transaction_id !== id || row.scheduled || row.nonce !== 0 || row.name !== "CONTRACTCALL")) return unknown;
    const originals = records.filter(row => row.result !== "DUPLICATE_TRANSACTION");
    if (originals.length !== 1 || originals[0].entity_id !== intent.allowlistedRouter) return unknown;
    const tx = originals[0];
    // The mirror reports a native or relayed call's sender as the payer's long-zero address, while
    // tokens are sent to the EVM alias used in calldata. Both forms identify the same trading account.
    const payerAddress = entityToEvmAddress(payer).toLowerCase();
    const sender = new Set<string>([tradingAddress, payerAddress]);
    const result = resultSchema.parse(await read("contracts/results/" + id + "?nonce=0&hbar=true"));
    const deadline = Math.floor(Math.min(Date.parse(quote.expiresAt), Date.parse(intent.expiresAt)) / 1000);
    const calldata = encodeFunctionData({ abi, functionName: "swapExactETHForTokens", args: [
      BigInt(intent.minOut), [entityToEvmAddress(SAUCERSWAP_TESTNET.whbarToken), entityToEvmAddress(intent.tokenOut)], tradingAddress, BigInt(deadline),
    ] });
    if (result.timestamp !== tx.consensus_timestamp || result.contract_id !== intent.allowlistedRouter ||
        result.to !== entityToEvmAddress(intent.allowlistedRouter) || !sender.has(result.from) ||
        String(result.amount) !== intent.amountIn || result.function_parameters.toLowerCase() !== calldata ||
        result.result !== tx.result) return unknown;
    const evidence = { ...base, feeAmount: String(tx.charged_tx_fee), feeUnit: "tinybar", blockOrConsensusRef: result.timestamp };
    if (result.status === "0x0" && tx.result !== "SUCCESS")
      return { ...evidence, status: tx.result === "CONTRACT_REVERT_EXECUTED" ? "REVERTED" as const : "FAILED" as const, verified: false };
    if (result.status !== "0x1" || tx.result !== "SUCCESS" || BigInt(result.timestamp.split(".")[0]) > BigInt(deadline)) return unknown;
    let received = 0n;
    const recipients = new Set<string>([pad(tradingAddress, { size: 32 }), pad(payerAddress as `0x${string}`, { size: 32 })]);
    const seen = new Set<number>();
    for (const log of result.logs) {
      if (seen.has(log.index)) return unknown;
      seen.add(log.index);
      if (log.address !== entityToEvmAddress(intent.tokenOut) || log.topics[0]?.toLowerCase() !== transfer) continue;
      if (log.topics.length !== 3 || !log.topics.slice(1).every(t => /^0x0{24}[a-f0-9]{40}$/i.test(t)) || !/^0x[a-f0-9]{64}$/i.test(log.data)) return unknown;
      if (recipients.has(log.topics[2].toLowerCase())) received += BigInt(log.data);
      if (recipients.has(log.topics[1].toLowerCase())) received -= BigInt(log.data);
    }
    if (received < BigInt(intent.minOut)) return unknown;
    return { ...evidence, status: "CONFIRMED" as const, verified: true, actualAmountIn: intent.amountIn, actualAmountOut: String(received) };
  } catch {
    return unknown;
  }
}
