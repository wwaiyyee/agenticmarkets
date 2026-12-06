import { describe, expect, it, vi } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import { createEnsService } from "@/modules/ens/service";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { fixtureAgentIdentity } from "../fixtures/contracts";
import type { ENSService } from "@/shared/interfaces";
import type { AgentIdentity } from "@/shared/types";
import { createInvestigationHandler } from "@/lib/investigate";
import { AnalysisResultSchema } from "@/components/AnalysisResults";

// Test-only signer and source; never imported by runtime.
const key = `0x${"1".repeat(64)}` as Hex;
const now = Date.parse("2026-12-06T01:00:00Z");
const identity: AgentIdentity = { ...fixtureAgentIdentity, ensName: "liquidity.aura-test.eth", role: "liquidity", provenance: "LIVE", signingAddress: privateKeyToAccount(key).address };
const config = { parentName: "aura-test.eth", rpcUrl: "https://rpc.example.test", agentKeysJson: JSON.stringify({ liquidity: key }) };
const observation = { chainId: 296, tokenAddress: "0.0.123", source: "test-only source", observedAt: new Date(now).toISOString(),
  blockRef: "provider-candle:test", payloadDigest: "a".repeat(64), tvlUsd: 10000, volume24hUsd: 1000 };
function service() { return createEnsService(config, async () => identity); }
async function run(ens: ENSService, extra = {}) {
  return runInvestigation("TEST", "0.0.123", 296, { now: () => now, loadObservations: async () => ({ liquidity: observation }),
    liquidityIdentity: { service: ens, parentName: config.parentName }, ...extra });
}

describe("Liquidity graph integration with the merged ENS service", () => {
  it.each([true, false])("returns the verified=%s attribution state through the authenticated API and frontend schema", async valid => {
    const ens = service();
    const adapter = valid ? ens : { ...ens, verifySignature: async () => false };
    const handler = createInvestigationHandler({ origin: () => "https://aura.test", session: async () => ({ address: "test-wallet" }), limit: async () => true,
      liquidityIdentity: () => ({ service: adapter, parentName: config.parentName }),
      run: (symbol, address, chain, deps) => runInvestigation(symbol, address, chain, { ...deps, now: () => now,
        loadObservations: async () => ({ liquidity: { ...observation, chainId: chain, tokenAddress: address } }) }),
    });
    const response = await handler(new Request("https://aura.test/api/investigate", { method: "POST", headers: { origin: "https://aura.test" },
      body: JSON.stringify({ tokenSymbol: "TEST", tokenAddress: `0x${"1".repeat(40)}`, chainId: 11155111 }) }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.mode).toBe(valid ? "READ_ONLY_LIQUIDITY_SIGNED" : "READ_ONLY_UNSIGNED");
    expect(body.observations).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(key);
    const parsed = AnalysisResultSchema.parse(body);
    expect(parsed.liquidityIdentity?.status).toBe(valid ? "VERIFIED" : "FAILED");
    expect(parsed.liquidityReport.status).toBe(valid ? "AVAILABLE" : "UNAVAILABLE");
    expect(parsed.policy.executionEligible).toBe(false);
  });
  it("signs actual specialist findings and verifies before Red-team consumes them", async () => {
    const ens = service();
    const redteam = vi.fn(async (state) => {
      expect(state.liquidityIdentity.status).toBe("VERIFIED");
      expect(state.liquidityReport.status).toBe("AVAILABLE");
      const { redteamAgentNode } = await import("@/modules/ai/agents/redteam-agent");
      return redteamAgentNode(state);
    });
    const result = await run(ens, { nodes: { redteam } });
    expect(redteam).toHaveBeenCalledTimes(2);
    expect(result.liquidityIdentity?.status).toBe("VERIFIED");
    if (result.liquidityIdentity?.status !== "VERIFIED") throw new Error("Test report missing");
    const signed = result.liquidityIdentity.signedReport;
    expect(signed.report.identitySnapshot).toEqual(identity);
    expect(JSON.parse(signed.report.summary)).toEqual({ instrument: { chainId: 296, tokenAddress: "0.0.123", tokenSymbol: "TEST" }, findings: result.liquidityReport });
    expect(signed.report.evidence[0].payloadDigest).toBe(observation.payloadDigest);
    expect(signed.report.evidence[0].reference).toBe("provider-candle:test"); // Never a fabricated EVM block.
    expect(signed.predictionHash).toBeUndefined();
    expect(await ens.verifySignature(signed, identity)).toBe(true);
    const tampered = structuredClone(signed);
    tampered.report.summary += " changed";
    expect(await ens.verifySignature(tampered, identity)).toBe(false);
    tampered.reportHash = sha256Hex(canonicalizeJson(tampered.report));
    expect(await ens.verifySignature(tampered, identity)).toBe(false);
    expect(result.policy.executionEligible).toBe(false);
    expect(result.policy.executionBlockers.join(" ")).toContain("remaining agent identities");
  });

  it.each(["lookup", "wrong-key", "verification", "substitution", "timeout"])("withholds findings and pool outputs on %s failure", async failure => {
    let ens = service();
    if (failure === "lookup") ens = { ...ens, resolveAgent: async () => { throw new Error("sensitive RPC details"); } };
    if (failure === "wrong-key") ens = createEnsService({ ...config, agentKeysJson: JSON.stringify({ liquidity: `0x${"2".repeat(64)}` }) }, async () => identity);
    if (failure === "verification") ens = { ...ens, verifySignature: async () => false };
    if (failure === "substitution") {
      const original = ens;
      ens = { ...ens, signReport: async report => original.signReport({ ...report, summary: "Different findings" }) };
    }
    if (failure === "timeout") ens = { ...ens, resolveAgent: async () => new Promise(() => {}) };
    const result = await run(ens, failure === "timeout" ? { timeoutMs: 20 } : {});
    expect(result.liquidityIdentity?.status).toBe("FAILED");
    expect(result.liquidityReport?.status).toBe("UNAVAILABLE");
    expect(result.poolLiquidity).toBeUndefined();
    expect(result.volume24h).toBeUndefined();
    expect(result.policy.score).toBeUndefined();
    expect(result.policy.executionEligible).toBe(false);
    expect(result.policy.missingEvidence.join(" ")).toContain("ENS attribution failed");
    expect(result.completedStages).toContain("human_review");
    expect(JSON.stringify(result)).not.toContain("sensitive RPC details");
  });

  it("does not sign missing findings and leaves public preview calls unsigned", async () => {
    const ens = service();
    const signReport = vi.spyOn(ens, "signReport");
    const absent = await run(ens, { loadObservations: async () => ({}) });
    expect(absent.liquidityIdentity?.status).toBe("FAILED");
    expect(signReport).not.toHaveBeenCalled();
    const preview = await run(ens, { liquidityIdentity: undefined });
    expect(preview.liquidityIdentity).toBeUndefined();
    expect(preview.liquidityReport?.status).toBe("AVAILABLE");
    expect(signReport).not.toHaveBeenCalled();
  });
});
