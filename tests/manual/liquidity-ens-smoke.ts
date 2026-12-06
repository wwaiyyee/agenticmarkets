/** Opt-in live reads and off-chain signing only. Never submits a transaction. */
import { loadEnvConfig } from "@next/env";
import { loadServerConfig } from "../../src/lib/config";
import { createServiceRegistry } from "../../src/lib/services";
import { runInvestigation } from "../../src/modules/ai/agents/investigation-graph";
import { loadLiveObservations } from "../../src/modules/ai/live-observations";
import { liquiditySignerAddress } from "./ens-signer-config";

async function main() {
  loadEnvConfig(process.cwd());
  if (process.env.AURA_LIVE_ENS_SMOKE !== "1") throw new Error("Set AURA_LIVE_ENS_SMOKE=1 to opt into provider reads and off-chain signing.");
  const config = loadServerConfig();
  if (!config.ENS_PARENT_NAME || !config.SEPOLIA_RPC_URL || !config.ENS_AGENT_KEYS_JSON) {
    throw new Error("NOT RUN: configure ENS_PARENT_NAME, SEPOLIA_RPC_URL and ENS_AGENT_KEYS_JSON in server secrets.");
  }
  // Explain the common public-address/private-key mix-up before constructing the service.
  liquiditySignerAddress(config.ENS_AGENT_KEYS_JSON);
  const { ens } = createServiceRegistry();
  // Wrapped-HBAR market context only; this is not the proposed 1,000 HBAR swap.
  const result = await runInvestigation("WHBAR", "0.0.15058", 296, {
    loadObservations: loadLiveObservations, timeoutMs: 30_000,
    liquidityIdentity: { service: ens, parentName: config.ENS_PARENT_NAME },
  });
  if (result.liquidityIdentity?.status !== "VERIFIED") throw new Error("FAIL: live Liquidity findings or ENS attribution unavailable. Report not accepted.");
  const signed = result.liquidityIdentity.signedReport;
  const identity = signed.report.identitySnapshot;
  const verified = await ens.verifySignature(signed, identity);
  const tampered = structuredClone(signed);
  tampered.report.summary += " changed";
  const tamperedVerified = await ens.verifySignature(tampered, identity);
  if (!verified || tamperedVerified) throw new Error("FAIL: live signature/tamper acceptance check failed.");
  console.log(JSON.stringify({ status: "PASS", scope: "Liquidity report attribution only", ensName: identity.ensName,
    signingAddress: identity.signingAddress, resolvedAtBlock: identity.resolvedAtBlock, blockHash: identity.blockHash,
    reportHash: signed.reportHash, verified, tamperedVerified, executionEligible: result.policy.executionEligible }, null, 2));
}
main().catch(error => {
  // Only locally authored failures are exposed; provider/config exceptions may contain credentials.
  const message = error instanceof Error && /^(NOT RUN:|FAIL:|Set AURA_LIVE_ENS_SMOKE)/.test(error.message)
    ? error.message : "FAIL: live integration unavailable; check server configuration and providers without sharing credentials.";
  console.error(message);
  process.exitCode = 1;
});
