"use client";
import { z } from "zod";
import { LiquidityIdentitySchema } from "@/lib/analysis-result-schema";
export { LiquidityIdentitySchema } from "@/lib/analysis-result-schema";

export function LiquidityIdentityProof({ proof }: { proof?: z.infer<typeof LiquidityIdentitySchema> }) {
  if (!proof) return <section className="analysis-findings" aria-label="Liquidity identity verification"><h3>Liquidity attribution: unsigned</h3><p>This analysis has no signed agent report. Use the signed-in investigation to request ENS verification.</p></section>;
  if (proof.status === "FAILED") return <section className="analysis-findings" aria-label="Liquidity identity verification"><h3>Liquidity attribution: FAIL</h3><p>{proof.reason}</p><p>The Liquidity report was withheld from downstream synthesis. Other source analysis can continue; no trade is authorized.</p></section>;
  const envelope = proof.signedReport;
  const identity = envelope.report.identitySnapshot;
  return <section className="analysis-findings" aria-label="Liquidity identity verification">
    <h3>Liquidity attribution: VERIFIED</h3>
    <ol className="analysis-workflow"><li>Finalized ENS identity resolved</li><li>Exact report signed</li><li>Signature and historical snapshot verified</li></ol>
    <p><strong>{identity.ensName}</strong> signed these Liquidity findings. The server verified the report against the recorded Sepolia identity snapshot.</p>
    <dl><dt>Agent signer</dt><dd style={{ overflowWrap: "anywhere" }}>{identity.signingAddress}</dd><dt>Finalized Sepolia block</dt><dd>{identity.resolvedAtBlock}</dd><dt>Report digest (SHA-256)</dt><dd style={{ overflowWrap: "anywhere" }}>{envelope.reportHash}</dd></dl>
    <p>This verifies attribution and integrity. It does not prove quote accuracy, profitability, forecast commitment or permission to execute. Signatures for the other agents are listed separately under per-agent report signatures.</p>
    <section className="expanded-record"><h4>Signed report and verification snapshot</h4><pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{JSON.stringify(envelope, null, 2)}</pre></section>
  </section>;
}
