import { privateKeyToAccount } from "viem/accounts";
import { describe, expect, it, vi } from "vitest";

import { createReportVerifier, reportTypedData } from "@/modules/ens/reportVerification";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { AgentIdentity, SignedReport } from "@/shared/types";
import { fixtureAgentIdentity, fixtureAgentReport, fixturePrediction } from "../fixtures/contracts";

const signer = privateKeyToAccount(`0x${"1".repeat(64)}`);
const otherSigner = privateKeyToAccount(`0x${"2".repeat(64)}`);
const identity: AgentIdentity = { ...fixtureAgentIdentity, provenance: "LIVE", signingAddress: signer.address };
const report = { ...fixtureAgentReport, provenance: "LIVE", identitySnapshot: identity } as const;
const prediction = { ...fixturePrediction, provenance: "LIVE", agent: identity } as const;

async function signedReport(account = signer, withPrediction = true): Promise<SignedReport> {
  const digests = {
    reportHash: sha256Hex(canonicalizeJson(report)),
    ...(withPrediction ? { predictionHash: sha256Hex(canonicalizeJson(prediction)) } : {}),
    nonce: "42",
  };
  const typedData = reportTypedData(digests);
  return { ...digests, report, eip712Domain: typedData.domain, signature: await account.signTypedData(typedData) };
}

describe("AURA ENS report verification", () => {
  it("recovers the expected signer and checks the recorded historical block", async () => {
    const read = vi.fn().mockResolvedValue(identity);
    const verify = createReportVerifier(read);
    await expect(verify(await signedReport(), identity, prediction)).resolves.toBe(true);
    await expect(verify(await signedReport(signer, false), identity)).resolves.toBe(true);
    await expect(verify(await signedReport(), identity)).resolves.toBe(false);
    await expect(verify(await signedReport(signer, false), identity, prediction)).resolves.toBe(false);
    expect(read).toHaveBeenCalledWith(identity.ensName, BigInt(identity.resolvedAtBlock));
  });

  it("rejects changes to the report, forecast, digest, or nonce", async () => {
    const verify = createReportVerifier(async () => identity);
    const signed = await signedReport();
    await expect(verify({ ...signed, report: { ...report, summary: "modified" } }, identity, prediction)).resolves.toBe(false);
    await expect(verify(signed, identity, { ...prediction, pBps: prediction.pBps + 1 })).resolves.toBe(false);
    await expect(verify({ ...signed, predictionHash: "a".repeat(64) }, identity, prediction)).resolves.toBe(false);
    await expect(verify({ ...signed, nonce: "43" }, identity, prediction)).resolves.toBe(false);
    await expect(verify({ ...signed, nonce: (1n << 256n).toString() }, identity, prediction)).resolves.toBe(false);
  });

  it("rejects a wrong signer, wrong domain, or fixture provenance", async () => {
    const verify = createReportVerifier(async () => identity);
    const signed = await signedReport();
    await expect(verify(await signedReport(otherSigner), identity, prediction)).resolves.toBe(false);
    await expect(verify({ ...signed, eip712Domain: { ...signed.eip712Domain, version: "2" } }, identity, prediction))
      .resolves.toBe(false);
    await expect(verify(signed, { ...identity, provenance: "TEST_FIXTURE" }, prediction)).resolves.toBe(false);
  });

  it("fails closed for a changed canonical block or unavailable historical records", async () => {
    const signed = await signedReport();
    const changedBlock = createReportVerifier(async () => ({ ...identity, blockHash: `0x${"a".repeat(64)}` }));
    const unavailable = createReportVerifier(async () => { throw new Error("history unavailable"); });
    await expect(changedBlock(signed, identity, prediction)).resolves.toBe(false);
    await expect(unavailable(signed, identity, prediction)).resolves.toBe(false);
  });
});
