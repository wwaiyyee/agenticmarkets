import type { Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";

import { createEnsService } from "@/modules/ens/service";
import type { AgentIdentity } from "@/shared/types";
import { fixtureAgentIdentity, fixtureAgentReport } from "../fixtures/contracts";

const key = `0x${"1".repeat(64)}` as Hex;
const otherKey = `0x${"2".repeat(64)}` as Hex;
const signer = privateKeyToAccount(key);
const identity: AgentIdentity = { ...fixtureAgentIdentity, provenance: "LIVE", signingAddress: signer.address };
const block = BigInt(identity.resolvedAtBlock);
const report = { ...fixtureAgentReport, provenance: "LIVE", identitySnapshot: identity } as const;
const config = {
  parentName: "aura-test.eth",
  rpcUrl: "https://rpc.example.test",
  agentKeysJson: JSON.stringify({ market: key }),
};

function resolver() {
  return vi.fn(async (name: string, atBlock?: bigint) => {
    if (name !== identity.ensName) throw new Error("Name not registered");
    return atBlock === undefined ? { ...identity, resolvedAtBlock: (block + 1n).toString() } : identity;
  });
}

describe("ENS service", () => {
  it("discovers resolvable agents within the configured six-name roster", async () => {
    const read = resolver();
    const service = createEnsService(config, read);
    const roster = await service.discoverAgents();

    expect(roster.map(agent => agent.ensName)).toEqual([identity.ensName]);
    expect(read.mock.calls.map(([name]) => name)).toEqual(
      ["market", "security", "liquidity", "redteam", "simulation", "decision"].map(role => `${role}.aura-test.eth`),
    );
    await expect(service.resolveAgent("market.other.eth")).rejects.toThrow("outside the configured agent roster");
    await expect(service.resolveAgentAt(identity.ensName, "0123")).rejects.toThrow();
  });

  it("does not expose provider error details", async () => {
    const service = createEnsService(config, async () => {
      throw new Error("RPC request failed: https://rpc.example.test/private-token");
    });
    const lookup = service.resolveAgent(identity.ensName);
    await expect(lookup).rejects.toThrow(/^Sepolia ENS identity could not be read\.$/);
    await expect(lookup).rejects.not.toHaveProperty("cause");
  });

  it("signs with the configured live address and a fresh uint256 nonce", async () => {
    const service = createEnsService(config, resolver());
    const first = await service.signReport(report);
    const second = await service.signReport(report);

    expect(BigInt(first.nonce)).toBeLessThan(1n << 256n);
    expect(first.nonce).not.toEqual(second.nonce);
    await expect(service.verifySignature(first, identity)).resolves.toBe(true);
    await expect(service.verifySignature(second, identity)).resolves.toBe(true);
  });

  it("rejects a mismatched key, stale signer records, and a noncanonical block", async () => {
    const wrongSigner = createEnsService({ ...config, agentKeysJson: JSON.stringify({ market: otherKey }) }, resolver());
    await expect(wrongSigner.signReport(report)).rejects.toThrow("key does not match");

    const changedSigner = createEnsService(config, async (_, atBlock) =>
      atBlock === undefined ? { ...identity, signingAddress: privateKeyToAccount(otherKey).address } : identity,
    );
    await expect(changedSigner.signReport(report)).rejects.toThrow("no longer verified");

    const changedBlock = createEnsService(config, async () => ({ ...identity, blockHash: `0x${"a".repeat(64)}` }));
    await expect(changedBlock.signReport(report)).rejects.toThrow("no longer verified");
  });

  it("rejects duplicate signer keys and omits onchain identities sharing a signer", async () => {
    expect(() => createEnsService(
      { ...config, agentKeysJson: JSON.stringify({ market: key, security: key }) },
      resolver(),
    )).toThrow("signer configuration is invalid");

    const duplicate = createEnsService(config, async name => {
      if (name === identity.ensName) return identity;
      if (name === "security.aura-test.eth") return { ...identity, role: "security", ensName: name };
      throw new Error("Name not registered");
    });
    await expect(duplicate.discoverAgents()).rejects.toThrow("roster is unavailable");
  });
});
