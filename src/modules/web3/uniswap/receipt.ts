import "server-only";
import { pad, toEventSelector } from "viem";
import { z } from "zod";
import { ApprovedTradeIntentSchema } from "@/shared/schemas";
import type { ExecutionReceipt } from "@/shared/types";
import { sameAddress, UNISWAP_SEPOLIA } from "./config";
import { checkUniversalRouterSwap } from "./router-actions";

const TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const Hex = z.string().regex(/^0x[0-9a-fA-F]*$/);
const Quantity = z.string().regex(/^0x[0-9a-fA-F]+$/).transform(v => BigInt(v));
const Address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const Hash = z.string().regex(/^0x[0-9a-fA-F]{64}$/);

const TxSchema = z.object({
  hash: Hash, from: Address, to: Address.nullable(), input: Hex, value: Quantity, chainId: Quantity,
  blockHash: Hash.nullable(), blockNumber: Quantity.nullable(),
}).passthrough();
const ReceiptSchema = z.object({
  transactionHash: Hash, status: z.enum(["0x0", "0x1"]), blockHash: Hash, blockNumber: Quantity, from: Address, to: Address.nullable(),
  gasUsed: Quantity, effectiveGasPrice: Quantity,
  logs: z.array(z.object({ address: Address, topics: z.array(Hash), data: Hex, logIndex: Quantity, removed: z.boolean().optional() })),
}).passthrough();
const BlockSchema = z.object({ hash: Hash, number: Quantity, timestamp: Quantity }).passthrough();

export type UniswapReceiptInput = {
  executionId: string;
  /** Server-stored approved intent; never client JSON. */
  intent: unknown;
  txHash: string;
  /** Calldata AURA prepared for this intent, when stored; the signed transaction must match it exactly. */
  preparedCalldata?: string;
};

export type UniswapReceiptOptions = { rpcUrl: string; fetchFn?: typeof fetch; minConfirmations?: number };

/**
 * Read-only Sepolia verification of a user-signed swap against its approved intent. CONFIRMED
 * requires a successful, canonical, sufficiently confirmed transaction from the approved wallet
 * to the allowlisted router with the approved decoded action, and the recipient's net output
 * token transfers covering minOut. Anything missing or inconsistent is UNKNOWN, never success.
 */
export async function verifyUniswapReceipt(input: UniswapReceiptInput, options: UniswapReceiptOptions): Promise<ExecutionReceipt> {
  const intent = ApprovedTradeIntentSchema.parse(input.intent);
  if (intent.network !== UNISWAP_SEPOLIA.network || intent.executionMode !== "USER_SIGNED" || !Hash.safeParse(input.txHash).success) {
    throw new Error("Not a verifiable user-signed Sepolia swap reference");
  }
  const fetchFn = options.fetchFn ?? fetch;
  const minConfirmations = BigInt(options.minConfirmations ?? 2);
  const base = {
    provenance: "LIVE" as const, executionId: input.executionId, intentId: intent.intentId, network: intent.network,
    transactionRef: input.txHash.toLowerCase(), sender: intent.actor, recipient: intent.recipient,
  };
  const unknown = (failureReason: string): ExecutionReceipt => ({ ...base, status: "UNKNOWN", verified: false, failureReason });

  let id = 0;
  async function rpc(method: string, params: unknown[]): Promise<unknown> {
    // The RPC URL can embed a provider key, so neither it nor provider errors are surfaced.
    const response = await fetchFn(options.rpcUrl, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (response.status !== 200) throw new Error("RPC unavailable");
    const body = await response.json() as { result?: unknown; error?: unknown };
    if (body.error !== undefined || !("result" in body)) throw new Error("RPC error");
    return body.result;
  }

  try {
    const chainId = Quantity.parse(await rpc("eth_chainId", []));
    if (chainId !== BigInt(UNISWAP_SEPOLIA.chainId)) return unknown("RPC is not Ethereum Sepolia.");
    const rawTx = await rpc("eth_getTransactionByHash", [input.txHash]);
    if (rawTx === null) return unknown("Transaction not found yet.");
    const tx = TxSchema.parse(rawTx);
    if (tx.hash.toLowerCase() !== base.transactionRef) return unknown("RPC returned a different transaction.");
    if (tx.blockNumber === null || tx.blockHash === null) return unknown("Transaction is pending.");

    // The signed transaction itself must be the approved action, whatever its outcome.
    if (tx.chainId !== BigInt(UNISWAP_SEPOLIA.chainId) || !tx.to || !sameAddress(tx.to, intent.allowlistedRouter)) {
      return unknown("Transaction is not the approved Sepolia router call.");
    }
    if (input.preparedCalldata !== undefined && tx.input.toLowerCase() !== input.preparedCalldata.toLowerCase()) {
      return unknown("Signed calldata differs from the prepared transaction.");
    }
    const block = BlockSchema.parse(await rpc("eth_getBlockByNumber", [`0x${tx.blockNumber.toString(16)}`, false]));
    if (block.hash.toLowerCase() !== tx.blockHash.toLowerCase()) return unknown("Transaction block is no longer canonical.");
    const decoded = checkUniversalRouterSwap(
      { to: tx.to, from: tx.from, data: tx.input, value: tx.value.toString(), chainId: Number(tx.chainId) },
      { from: intent.actor, recipient: intent.recipient, tokenOut: intent.tokenOut, amountIn: BigInt(intent.amountIn), minOut: BigInt(intent.minOut),
        latestDeadline: BigInt(Math.floor(Date.parse(intent.expiresAt) / 1000)), nowSeconds: block.timestamp - 1n },
    );
    if (!decoded.ok) return unknown(`Transaction does not match the approved action: ${decoded.violations[0]}`);

    const receipt = ReceiptSchema.parse(await rpc("eth_getTransactionReceipt", [input.txHash]));
    if (receipt.transactionHash.toLowerCase() !== base.transactionRef || receipt.blockHash.toLowerCase() !== block.hash.toLowerCase() ||
        receipt.blockNumber !== block.number || !sameAddress(receipt.from, intent.actor)) {
      return unknown("Receipt does not belong to the canonical transaction.");
    }
    const head = Quantity.parse(await rpc("eth_blockNumber", []));
    if (head - receipt.blockNumber + 1n < minConfirmations) return unknown("Awaiting confirmations.");

    const evidence = {
      ...base, feeAmount: (receipt.gasUsed * receipt.effectiveGasPrice).toString(), feeUnit: "wei",
      blockOrConsensusRef: `${receipt.blockNumber.toString()}:${receipt.blockHash.toLowerCase()}`,
    };
    if (receipt.status === "0x0") return { ...evidence, status: "REVERTED", verified: false, failureReason: "Transaction reverted on chain." };

    const recipient = pad(intent.recipient.toLowerCase() as `0x${string}`, { size: 32 });
    let received = 0n;
    const seen = new Set<bigint>();
    for (const log of receipt.logs) {
      if (log.removed || seen.has(log.logIndex)) return unknown("Receipt logs are inconsistent.");
      seen.add(log.logIndex);
      if (!sameAddress(log.address, intent.tokenOut) || log.topics[0]?.toLowerCase() !== TRANSFER) continue;
      if (log.topics.length !== 3 || !/^0x[0-9a-fA-F]{64}$/.test(log.data)) return unknown("Output token transfer log is malformed.");
      if (log.topics[2].toLowerCase() === recipient) received += BigInt(log.data);
      if (log.topics[1].toLowerCase() === recipient) received -= BigInt(log.data);
    }
    if (received < BigInt(intent.minOut)) return unknown("Recipient received less than the approved minimum.");
    return { ...evidence, status: "CONFIRMED", verified: true, actualAmountIn: tx.value.toString(), actualAmountOut: received.toString() };
  } catch {
    return unknown("Sepolia evidence is unavailable or malformed.");
  }
}
