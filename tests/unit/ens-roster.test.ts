import { describe, expect, it, vi } from "vitest";

import { readEnsRoster } from "@/modules/ens/readRoster";
import type { AgentIdentity } from "@/shared/types";

describe("ENS roster", () => {
  it("does not make RPC requests when configuration is absent", async () => {
    const createResolver = vi.fn();
    await expect(readEnsRoster(() => ({ ENS_PARENT_NAME: undefined, SEPOLIA_RPC_URL: undefined }), createResolver))
      .resolves.toEqual([]);
    expect(createResolver).not.toHaveBeenCalled();
  });

  it("requests all six configured agent names and keeps successful reads", async () => {
    const identity: AgentIdentity = {
      ensName: "market.aura-demo.eth",
      role: "market",
      capabilities: ["forecast"],
      version: "1.0.0",
      signingAddress: "0x1111111111111111111111111111111111111111",
      resolverAddress: "0x2222222222222222222222222222222222222222",
      chainId: 11155111,
      resolvedAtBlock: "42",
      blockHash: `0x${"a".repeat(64)}`,
      provenance: "LIVE",
    };
    const resolve = vi.fn(async (name: string) => {
      if (name === identity.ensName) return identity;
      throw new Error("Unavailable");
    });
    const createResolver = vi.fn(() => resolve);
    const config = { ENS_PARENT_NAME: "aura-demo.eth", SEPOLIA_RPC_URL: "https://example.test" };
    await expect(readEnsRoster(() => config, createResolver)).resolves.toEqual([identity]);
    expect(createResolver).toHaveBeenCalledWith(config.ENS_PARENT_NAME, config.SEPOLIA_RPC_URL);
    expect(resolve.mock.calls.flat()).toEqual(
      ["market", "security", "liquidity", "redteam", "simulation", "decision"].map(role => `${role}.aura-demo.eth`),
    );
  });
});
