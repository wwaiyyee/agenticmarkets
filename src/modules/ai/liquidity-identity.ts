import "server-only";
import { randomUUID } from "node:crypto";
import { normalize } from "viem/ens";
import { canonicalizeJson } from "@/shared/canonical";
import type { ENSService } from "@/shared/interfaces";
import { AgentIdentitySchema, AgentReportSchema, SCHEMA_VERSION, SignedReportSchema } from "@/shared/schemas";
import type { SignedReport } from "@/shared/types";
import type { AgentReport, InvestigationState } from "./agents/types";
import { InternalReportSchema } from "./agents/report";

export type LiquidityIdentityResult =
  | { status: "VERIFIED"; signedReport: SignedReport }
  | { status: "FAILED"; reason: string };
export type LiquidityIdentityDependencies = { service: ENSService; parentName?: string };

/** Report-only attribution. No forecast, commitment, trade approval or side effect on-chain. */
export async function signAndVerifyLiquidity(
  state: InvestigationState, value: AgentReport, investigationId: string,
  deps: LiquidityIdentityDependencies,
): Promise<SignedReport> {
  const findings = InternalReportSchema.parse(value);
  const sources = [state.observations?.liquidity, state.observations?.quote].filter(source => source !== undefined);
  if (findings.role !== "liquidity" || findings.status === "UNAVAILABLE" || !sources.length) {
    throw new Error("Available source-backed Liquidity findings required");
  }
  if (!deps.parentName) throw new Error("ENS parent is not configured");
  const name = normalize(`liquidity.${deps.parentName.trim()}`);
  const identity = AgentIdentitySchema.parse(await deps.service.resolveAgent(name));
  if (identity.ensName !== name || identity.role !== "liquidity" || identity.provenance !== "LIVE" || identity.chainId !== 11155111) {
    throw new Error("Liquidity identity mismatch");
  }
  const report = AgentReportSchema.parse({
    investigationId, reportId: randomUUID(), identitySnapshot: identity, role: "liquidity",
    riskScore: findings.riskScore ?? null,
    // Provider payload validation, not independent assurance that the market is safe.
    evidence: sources.map(source => ({ sourceId: source.source, observedAt: source.observedAt, reference: source.blockRef,
      payloadDigest: source.payloadDigest, evidenceType: "liquidity-observation", status: "VERIFIED" })),
    // Bind complete findings, timestamp, method and asset/network context, not only prose.
    summary: canonicalizeJson({ instrument: { chainId: state.chainId, tokenAddress: state.tokenAddress, tokenSymbol: state.tokenSymbol }, findings,
      ...(state.observations?.quote ? { tradeQuote: state.observations.quote.quote } : {}) }),
    criticalFlags: findings.recommendation === "REJECT" ? ["Liquidity specialist recommends rejection"] : [],
    schemaVersion: SCHEMA_VERSION, provenance: "LIVE",
  });
  const signed = SignedReportSchema.parse(await deps.service.signReport(report));
  if (signed.predictionHash !== undefined || canonicalizeJson(signed.report) !== canonicalizeJson(report) ||
      !await deps.service.verifySignature(signed, identity)) {
    throw new Error("Liquidity report verification failed");
  }
  return signed;
}
