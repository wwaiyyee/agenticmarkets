import "server-only";
import type { Collection, Document } from "mongodb";
import { createPublicClient, http, type Hash, type PublicClient } from "viem";
import { hederaTestnet } from "viem/chains";
import { loadServerConfig, type ServerConfig } from "./config";
import { COLLECTIONS, getCollection } from "./mongodb";

/**
 * AURA service fees on Hedera Testnet, paid by the user's own wallet (MetaMask via the Hedera
 * JSON-RPC relay) to AURA's treasury account. Off unless ENABLE_SERVICE_FEES=true. A fee is only
 * accepted after the server reads the transaction from the network: successful, sent by the
 * signed-in wallet, to the treasury, at least the fee, recent, on chain 296, and never used before.
 */
export type FeeSettings = { recipientAccountId: string; recipientEvm: `0x${string}`; analysisFeeTinybars: bigint; swapFeeBps: number };
export type FeePurpose = "ANALYSIS" | "SWAP_FEE";

const HEDERA_ID = /^0\.0\.(\d+)$/;
/** Long-zero EVM address of a Hedera account (0.0.N → 0x000…N in hex). */
export function longZeroAddress(accountId: string): `0x${string}` {
  const match = HEDERA_ID.exec(accountId);
  if (!match) throw new Error("Invalid Hedera account ID");
  return `0x${BigInt(match[1]).toString(16).padStart(40, "0")}`;
}

export function loadFeeSettings(config: Pick<ServerConfig, "ENABLE_SERVICE_FEES" | "AURA_FEE_RECIPIENT_ACCOUNT_ID" | "HEDERA_AGENT_ACCOUNT_ID" | "AURA_ANALYSIS_FEE_TINYBARS" | "AURA_SWAP_FEE_BPS"> = loadServerConfig()): FeeSettings | null {
  if (!config.ENABLE_SERVICE_FEES) return null;
  const recipientAccountId = config.AURA_FEE_RECIPIENT_ACCOUNT_ID ?? config.HEDERA_AGENT_ACCOUNT_ID;
  if (!recipientAccountId || !HEDERA_ID.test(recipientAccountId)) throw new Error("Service fees need a Hedera treasury account");
  return { recipientAccountId, recipientEvm: longZeroAddress(recipientAccountId), analysisFeeTinybars: BigInt(config.AURA_ANALYSIS_FEE_TINYBARS), swapFeeBps: config.AURA_SWAP_FEE_BPS };
}

/** Swap fee in tinybars for a raw HBAR input amount, rounded down but at least one tinybar. */
export function swapFeeTinybars(amountIn: string, bps: number): bigint {
  const fee = (BigInt(amountIn) * BigInt(bps)) / 10_000n;
  return fee > 0n ? fee : 1n;
}

export type FeeErrorCode = "MISSING" | "NOT_FOUND" | "FAILED" | "WRONG_NETWORK" | "WRONG_SENDER" | "WRONG_RECIPIENT" | "UNDERPAID" | "STALE" | "REUSED" | "UNAVAILABLE";
const MESSAGES: Record<FeeErrorCode, string> = {
  MISSING: "This action needs the AURA fee payment from your wallet.",
  NOT_FOUND: "The fee payment was not found on Hedera Testnet yet. Wait a few seconds and retry with the same payment.",
  FAILED: "The fee payment did not succeed on Hedera Testnet.",
  WRONG_NETWORK: "The fee payment must be made on Hedera Testnet (chain 296).",
  WRONG_SENDER: "The fee payment must come from the wallet you are signed in with.",
  WRONG_RECIPIENT: "The fee payment was not sent to AURA's treasury.",
  UNDERPAID: "The fee payment is less than the required fee.",
  STALE: "The fee payment is too old. Make a new payment.",
  REUSED: "This fee payment was already used for another request.",
  UNAVAILABLE: "Fee verification is temporarily unavailable. No analysis or swap was started.",
};
export class FeePaymentError extends Error {
  constructor(readonly code: FeeErrorCode) { super(MESSAGES[code]); this.name = "FeePaymentError"; }
}

type Client = Pick<PublicClient, "getTransactionReceipt" | "getTransaction" | "getBlock">;
export type VerifyFeeInput = { txHash: string | null | undefined; payer: string; purpose: FeePurpose; investigationId: string; minTinybars: bigint; settings: FeeSettings };
export type VerifyFeeDeps = { client?: Client; payments?: () => Promise<Collection<Document>>; now?: () => number; sleep?: (ms: number) => Promise<void>; attempts?: number };

const MAX_AGE_MS = 30 * 60_000, WEIBARS_PER_TINYBAR = 10_000_000_000n;
let sharedClient: Client | undefined;
const defaultClient = () => (sharedClient ??= createPublicClient({ chain: hederaTestnet, transport: http(process.env.HEDERA_TESTNET_RPC_URL || undefined) }));

/** Verifies one fee payment and records it once. Returns the paid amount in tinybars. */
export async function verifyFeePayment(input: VerifyFeeInput, deps: VerifyFeeDeps = {}): Promise<bigint> {
  if (!input.txHash || !/^0x[0-9a-fA-F]{64}$/.test(input.txHash)) throw new FeePaymentError("MISSING");
  const hash = input.txHash.toLowerCase() as Hash, client = deps.client ?? defaultClient();
  const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms))), now = deps.now ?? Date.now;
  let receipt: Awaited<ReturnType<Client["getTransactionReceipt"]>> | undefined;
  for (let attempt = 1; attempt <= (deps.attempts ?? 8) && !receipt; attempt++) {
    try { receipt = await client.getTransactionReceipt({ hash }); }
    catch (error) {
      if (!(error instanceof Error) || !/not be found|not found/i.test(error.message)) throw new FeePaymentError("UNAVAILABLE");
      if (attempt < (deps.attempts ?? 8)) await sleep(2500);
    }
  }
  if (!receipt) throw new FeePaymentError("NOT_FOUND");
  if (receipt.status !== "success") throw new FeePaymentError("FAILED");
  let transaction: Awaited<ReturnType<Client["getTransaction"]>>, block: Awaited<ReturnType<Client["getBlock"]>>;
  try { [transaction, block] = await Promise.all([client.getTransaction({ hash }), client.getBlock({ blockNumber: receipt.blockNumber })]); }
  catch { throw new FeePaymentError("UNAVAILABLE"); }
  if (transaction.chainId !== undefined && transaction.chainId !== hederaTestnet.id) throw new FeePaymentError("WRONG_NETWORK");
  if (transaction.from.toLowerCase() !== input.payer.toLowerCase()) throw new FeePaymentError("WRONG_SENDER");
  if (transaction.to?.toLowerCase() !== input.settings.recipientEvm.toLowerCase()) throw new FeePaymentError("WRONG_RECIPIENT");
  const tinybars = transaction.value / WEIBARS_PER_TINYBAR;
  if (tinybars < input.minTinybars) throw new FeePaymentError("UNDERPAID");
  const age = now() - Number(block.timestamp) * 1000;
  if (age > MAX_AGE_MS || age < -5 * 60_000) throw new FeePaymentError("STALE");

  // One payment, one purpose: the transaction hash is the record's key, so a replay cannot pay twice.
  const payments = await (deps.payments ?? (() => getCollection(COLLECTIONS.feePayments)))();
  const record = { _id: `hedera-testnet:${hash}`, purpose: input.purpose, investigationId: input.investigationId, payer: input.payer.toLowerCase(), tinybars: tinybars.toString(), verifiedAt: new Date(now()).toISOString() };
  try { await payments.insertOne(record as unknown as Document); }
  catch (error) {
    if ((error as { code?: number }).code !== 11000) throw new FeePaymentError("UNAVAILABLE");
    const existing = await payments.findOne({ _id: record._id } as Document);
    if (existing?.purpose !== input.purpose || existing?.investigationId !== input.investigationId) throw new FeePaymentError("REUSED");
  }
  return tinybars;
}
