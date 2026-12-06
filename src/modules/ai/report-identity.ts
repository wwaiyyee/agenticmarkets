import "server-only";
import { normalize } from "viem/ens";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { AgentReportSchema, SignedReportSchema } from "@/shared/schemas";
import type { ENSService } from "@/shared/interfaces";
import type { SignedReport } from "@/shared/types";
import type { AgentReport, InvestigationState } from "./agents/types";
import { InternalReportSchema } from "./agents/report";

export type ReportIdentity = { status: "VERIFIED"; signedReport: SignedReport } | { status: "FAILED"; reason: string };
export type ReportIdentityDependencies = { service: ENSService; parentName?: string };

/** Each signature binds the complete findings and original source references to its own ENS role. */
export async function signAgentReport(state: InvestigationState, input: AgentReport, investigationId: string, deps: ReportIdentityDependencies): Promise<SignedReport> {
  const findings = InternalReportSchema.parse(input);
  if (!deps.parentName || findings.status === "UNAVAILABLE") throw new Error("Source-backed findings and configured identity required");
  const name = normalize(`${findings.role}.${deps.parentName.trim()}`);
  const identity = await deps.service.resolveAgent(name);
  if (identity.ensName !== name || identity.role !== findings.role || identity.provenance !== "LIVE" || identity.chainId !== 11155111) throw new Error("Agent identity mismatch");
  const sources = findings.evidence.filter(item => item.payloadDigest && /^[a-f0-9]{64}$/.test(item.payloadDigest));
  if (!sources.length) throw new Error("Original source digest required");
  const report = AgentReportSchema.parse({ investigationId, reportId: `${investigationId}:${findings.role}`, identitySnapshot: identity, role: findings.role,
    riskScore: findings.riskScore ?? null, evidence: sources.map(item => ({ sourceId: item.source, observedAt: item.observedAt,
      ...(item.blockRef ? { reference: item.blockRef } : {}), payloadDigest: item.payloadDigest, evidenceType: item.type, status: "VERIFIED" })),
    summary: canonicalizeJson({ instrument: { chainId: state.chainId, tokenAddress: state.tokenAddress, tokenSymbol: state.tokenSymbol }, findings,
      ...(state.observations?.quote ? { tradeQuote: state.observations.quote.quote } : {}) }),
    criticalFlags: findings.recommendation === "REJECT" ? ["Specialist recommends rejection"] : [], schemaVersion: "1.0.0", provenance: "LIVE" });
  const signed = SignedReportSchema.parse(await deps.service.signReport(report));
  if (signed.reportHash !== sha256Hex(canonicalizeJson(report)) || signed.predictionHash !== undefined || canonicalizeJson(signed.report) !== canonicalizeJson(report) || !await deps.service.verifySignature(signed, identity)) throw new Error("Agent report signature invalid");
  return signed;
}
