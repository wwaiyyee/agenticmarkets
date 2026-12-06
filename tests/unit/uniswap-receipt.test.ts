import { describe, expect, it, vi } from "vitest";
import { pad, toEventSelector } from "viem";
import { ExecutionReceiptSchema } from "@/shared/schemas";
import type { ApprovedTradeIntent } from "@/shared/types";
import { verifyUniswapReceipt } from "@/modules/web3/uniswap/receipt";
import { fixtureLiveApprovedIntent } from "../fixtures/contracts";
import { CAPTURED_SEPOLIA_SWAP as C } from "../fixtures/uniswap-sepolia";

const ETH = "0x0000000000000000000000000000000000000000";
const USER = C.from;
const OTHER = "0x4444444444444444444444444444444444444444";
const TX = "0x" + "ab".repeat(32);
const BLOCK_HASH = "0x" + "cd".repeat(32);
const POOL_MANAGER = "0xE03A1074c86CFeDd5C142C4F04F1a1536e203543";
const TRANSFER = toEventSelector("Transfer(address,address,uint256)");
const hex = (n: bigint | number) => `0x${BigInt(n).toString(16)}`;
const word = (n: bigint) => `0x${n.toString(16).padStart(64, "0")}`;

const intent: ApprovedTradeIntent = {
  ...fixtureLiveApprovedIntent, intentId: "intent-1", network: "ethereum-sepolia", chainId: 11155111, executionMode: "USER_SIGNED",
  actor: USER, recipient: USER, allowlistedRouter: C.to, tokenIn: ETH, tokenOut: C.tokenOut, amountIn: C.value, minOut: C.minOut.toString(),
  slippageBps: 100, expiresAt: new Date(Number(C.deadline) * 1000).toISOString(),
};
const transferLog = (from: string, to: string, amount: bigint, logIndex = 1, address: string = C.tokenOut) =>
  ({ address, topics: [TRANSFER, pad(from as `0x${string}`, { size: 32 }), pad(to as `0x${string}`, { size: 32 })], data: word(amount), logIndex: hex(logIndex), removed: false });

type Chain = {
  chainId?: string; tx?: Record<string, unknown> | null; receipt?: Record<string, unknown>; block?: Record<string, unknown>; head?: bigint; rpcStatus?: number; rpcError?: boolean;
};
function rpc(chain: Chain = {}) {
  const tx = chain.tx === null ? null : {
    hash: TX, from: USER, to: C.to, input: C.data, value: hex(BigInt(C.value)), chainId: hex(11155111), blockHash: BLOCK_HASH, blockNumber: hex(100),
    ...chain.tx,
  };
  const receipt = {
    transactionHash: TX, status: "0x1", blockHash: BLOCK_HASH, blockNumber: hex(100), from: USER, to: C.to, gasUsed: hex(200_000), effectiveGasPrice: hex(2_000_000),
    logs: [transferLog(POOL_MANAGER, USER, 46_767_107n)], ...chain.receipt,
  };
  const block = { hash: BLOCK_HASH, number: hex(100), timestamp: hex(C.deadline - 300n), ...chain.block };
  return vi.fn<typeof fetch>(async (_url, init) => {
    const { method } = JSON.parse(String(init?.body)) as { method: string };
    const result = ({
      eth_chainId: chain.chainId ?? hex(11155111), eth_getTransactionByHash: tx, eth_getBlockByNumber: block,
      eth_getTransactionReceipt: receipt, eth_blockNumber: hex(chain.head ?? 105n),
    } as Record<string, unknown>)[method];
    return { status: chain.rpcStatus ?? 200, json: async () => (chain.rpcError ? { error: { message: "boom" } } : { jsonrpc: "2.0", id: 1, result }) } as Response;
  });
}
const verify = (chain?: Chain, extra: { preparedCalldata?: string; intent?: unknown } = {}) =>
  verifyUniswapReceipt({ executionId: "exec-1", intent: extra.intent ?? intent, txHash: TX, preparedCalldata: extra.preparedCalldata }, { rpcUrl: "https://rpc.test/secret-key", fetchFn: rpc(chain) });

describe("Uniswap Sepolia receipt verification", () => {
  it("confirms the approved swap from canonical, confirmed chain evidence", async () => {
    const receipt = await verify(undefined, { preparedCalldata: C.data });
    expect(ExecutionReceiptSchema.parse(receipt)).toEqual(receipt);
    expect(receipt).toEqual({
      provenance: "LIVE", executionId: "exec-1", intentId: "intent-1", network: "ethereum-sepolia", transactionRef: TX, sender: USER, recipient: USER,
      status: "CONFIRMED", verified: true, actualAmountIn: C.value, actualAmountOut: "46767107", feeAmount: "400000000000", feeUnit: "wei",
      blockOrConsensusRef: `100:${BLOCK_HASH}`,
    });
  });

  it("nets out tokens the recipient sent away and ignores other tokens", async () => {
    const logs = [transferLog(POOL_MANAGER, USER, 50_000_000n), transferLog(USER, OTHER, 2_000_000n, 2), transferLog(POOL_MANAGER, USER, 9n, 3, OTHER)];
    expect(await verify({ receipt: { logs } })).toMatchObject({ status: "CONFIRMED", actualAmountOut: "48000000" });
  });

  it("reports an on-chain revert of the approved action as REVERTED, not success", async () => {
    expect(await verify({ receipt: { status: "0x0", logs: [] } })).toMatchObject({ status: "REVERTED", verified: false, feeAmount: "400000000000" });
  });

  it.each([
    ["wrong chain RPC", { chainId: hex(1) }],
    ["unknown transaction", { tx: null }],
    ["pending transaction", { tx: { blockHash: null, blockNumber: null } }],
    ["different hash returned", { tx: { hash: "0x" + "ef".repeat(32) } }],
    ["other sender", { tx: { from: OTHER } }],
    ["other target", { tx: { to: OTHER } }],
    ["contract creation", { tx: { to: null } }],
    ["other value", { tx: { value: hex(BigInt(C.value) + 1n) } }],
    ["other calldata", { tx: { input: C.data.slice(0, -44) + "00" } }],
    ["unexpected trailing data", { tx: { input: C.data + "00" } }],
    ["reorged block", { block: { hash: "0x" + "99".repeat(32) } }],
    ["receipt from other block", { receipt: { blockHash: "0x" + "99".repeat(32) } }],
    ["receipt for other tx", { receipt: { transactionHash: "0x" + "ef".repeat(32) } }],
    ["too few confirmations", { head: 100n }],
    ["output below minimum", { receipt: { logs: [transferLog(POOL_MANAGER, USER, C.minOut - 1n)] } }],
    ["output to someone else", { receipt: { logs: [transferLog(POOL_MANAGER, OTHER, 46_767_107n)] } }],
    ["no transfer logs", { receipt: { logs: [] } }],
    ["removed log", { receipt: { logs: [{ ...transferLog(POOL_MANAGER, USER, 46_767_107n), removed: true }] } }],
    ["duplicate log index", { receipt: { logs: [transferLog(POOL_MANAGER, USER, 30_000_000n), transferLog(POOL_MANAGER, USER, 30_000_000n)] } }],
    ["malformed receipt", { receipt: { status: "success" } }],
    ["RPC HTTP error", { rpcStatus: 500 }],
    ["RPC error body", { rpcError: true }],
  ] as [string, Chain][])("returns UNKNOWN for %s", async (_label, chain) => {
    const receipt = await verify(chain);
    expect(receipt).toMatchObject({ status: "UNKNOWN", verified: false });
    expect(JSON.stringify(receipt)).not.toContain("secret-key");
  });

  it("requires the signed calldata to equal the prepared calldata when stored", async () => {
    // A changed provider tag still decodes, so only the stored-calldata comparison catches it.
    expect(await verify(undefined, { preparedCalldata: C.data.slice(0, -2) + "ff" })).toMatchObject({ status: "UNKNOWN" });
  });

  it("refuses to treat non-Sepolia or autonomous intents as user swaps", async () => {
    await expect(verify(undefined, { intent: { ...intent, network: "hedera-testnet", chainId: 296, executionMode: "AGENT_AUTONOMOUS" } })).rejects.toThrow();
    await expect(verifyUniswapReceipt({ executionId: "e", intent, txHash: "0x12" }, { rpcUrl: "https://rpc.test", fetchFn: rpc() })).rejects.toThrow();
  });
});
