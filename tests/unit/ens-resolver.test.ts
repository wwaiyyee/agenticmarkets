import { describe, expect, it, vi } from "vitest";

import { createEnsIdentityResolver } from "@/modules/ens/resolveAgent";

const block = { number: BigInt(42), hash: `0x${"a".repeat(64)}` };
const signer = `0x${"1".repeat(40)}`;
const resolver = `0x${"2".repeat(40)}`;

function setup() {
  const client = {
    getChainId: vi.fn().mockResolvedValue(11155111),
    getBlock: vi.fn().mockResolvedValue(block),
    getEnsAddress: vi.fn().mockResolvedValue(signer),
    getEnsResolver: vi.fn().mockResolvedValue(resolver),
    getEnsText: vi.fn(({ key }: { key: string }) => Promise.resolve({
      "aura.role": "liquidity",
      "aura.capabilities": '["uniswap-quote-review"]',
      "aura.version": "1.0.0",
    }[key] ?? null)),
  };

  return { client, lookup: createEnsIdentityResolver("aura-demo.eth", "", client) };
}

describe("Sepolia ENS agent identity", () => {
  it("normalizes the roster name and pins every record to one canonical block", async () => {
    const { client, lookup } = setup();
    const name = "liquidity.aura-demo.eth";
    await expect(lookup("Liquidity.Aura-Demo.eth")).resolves.toMatchObject({
      ensName: name,
      role: "liquidity",
      capabilities: ["uniswap-quote-review"],
      signingAddress: signer,
      resolverAddress: resolver,
      resolvedAtBlock: "42",
      blockHash: block.hash,
    });
    expect(client.getBlock.mock.calls).toEqual([[{ blockTag: "finalized" }], [{ blockNumber: block.number }]]);
    expect(client.getEnsAddress).toHaveBeenCalledWith({ name, blockNumber: block.number, strict: true });
    expect(client.getEnsResolver).toHaveBeenCalledWith({ name, blockNumber: block.number });
    expect(client.getEnsText.mock.calls.map(([query]) => query)).toEqual(
      ["aura.role", "aura.capabilities", "aura.version"].map(key => ({ name, key, blockNumber: block.number, strict: true })),
    );
  });

  it("rejects a name outside the roster before making RPC calls", async () => {
    const { client, lookup } = setup();
    await expect(lookup("liquidity.other.eth")).rejects.toThrow("outside");
    expect(client.getChainId).not.toHaveBeenCalled();
  });

  it("rejects an endpoint on the wrong chain", async () => {
    const { client, lookup } = setup();
    client.getChainId.mockResolvedValue(1);
    await expect(lookup("liquidity.aura-demo.eth")).rejects.toThrow("Sepolia");
    expect(client.getBlock).not.toHaveBeenCalled();
  });

  it("rejects an ENS profile whose role disagrees with its roster name", async () => {
    const { client, lookup } = setup();
    client.getEnsText.mockResolvedValueOnce("market");
    await expect(lookup("liquidity.aura-demo.eth")).rejects.toThrow("records");
  });

  it.each([null, `0x${"0".repeat(40)}`])("rejects an absent signer (%s)", async signingAddress => {
    const { client, lookup } = setup();
    client.getEnsAddress.mockResolvedValue(signingAddress);
    await expect(lookup("liquidity.aura-demo.eth")).rejects.toThrow("records");
  });

  it("rejects the zero resolver address", async () => {
    const { client, lookup } = setup();
    client.getEnsResolver.mockResolvedValue(`0x${"0".repeat(40)}`);
    await expect(lookup("liquidity.aura-demo.eth")).rejects.toThrow("records");
  });

  it.each(['invalid JSON', '{"review": true}', '[" "]'])("rejects malformed capabilities (%s)", async capabilities => {
    const { client, lookup } = setup();
    client.getEnsText.mockResolvedValueOnce("liquidity").mockResolvedValueOnce(capabilities);
    await expect(lookup("liquidity.aura-demo.eth")).rejects.toThrow();
  });


  it("rejects a historical block that changes during the read", async () => {
    const { client, lookup } = setup();
    client.getBlock.mockResolvedValueOnce(block).mockResolvedValueOnce({ ...block, hash: `0x${"b".repeat(64)}` });
    await expect(lookup("liquidity.aura-demo.eth", block.number)).rejects.toThrow("no longer canonical");
  });
});
