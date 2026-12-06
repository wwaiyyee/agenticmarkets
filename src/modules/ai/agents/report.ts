import { z } from "zod";
import type { AgentReport, AgentEvidence, InvestigationState } from "./types";
import type { ObservationOrigin } from "../evidence";
export const InternalReportSchema = z.object({
  role: z.enum(["market", "security", "liquidity", "redteam", "simulation", "decision"]),
  status: z.enum(["AVAILABLE", "PARTIAL", "UNAVAILABLE"]), method: z.string().min(1),
  recommendation: z.enum(["APPROVE", "REJECT", "INVESTIGATE"]),
  confidence: z.number().int().min(0).max(100), riskScore: z.number().int().min(0).max(100).optional(),
  reasoning: z.string().min(1).max(20000), timestamp: z.string().datetime({ offset: true }),
  evidence: z.array(z.object({
    type: z.enum(["price", "technical", "contract", "liquidity", "simulation", "reasoning"]),
    value: z.union([z.string(), z.number().finite()]), source: z.string().min(1),
    observedAt: z.string().datetime({ offset: true }), blockRef: z.string().optional(), payloadDigest: z.string().optional(),
  }).strict()).max(200),
}).strict().superRefine((r, ctx) => {
  if (r.status !== "AVAILABLE" && (r.riskScore !== undefined || r.recommendation !== "INVESTIGATE" || r.confidence !== 0)) {
    ctx.addIssue({ code: "custom", message: "Unavailable reports must abstain without a risk score" });
  }
  if (r.status === "AVAILABLE" && (r.riskScore === undefined || r.evidence.length === 0)) {
    ctx.addIssue({ code: "custom", message: "Available reports require risk and evidence" });
  }
});
export const analysisTime = (state: InvestigationState) => state.analysisAt ?? new Date().toISOString();
export function unavailable(role: AgentReport["role"], reason: string, state: InvestigationState): AgentReport {
  return { role, status: "UNAVAILABLE", method: "unavailable/v1", recommendation: "INVESTIGATE", confidence: 0,
    reasoning: reason, evidence: [], timestamp: analysisTime(state) };
}
export function sourced(type: AgentEvidence["type"], value: string | number, origin: ObservationOrigin): AgentEvidence {
  return { type, value, source: origin.source, observedAt: origin.observedAt, blockRef: origin.blockRef, payloadDigest: origin.payloadDigest };
}

/** Preserve original source times/digests when later specialists derive findings. */
export function sourceEvidence(reports: (AgentReport | undefined)[]): AgentEvidence[] {
  const seen = new Set<string>();
  return reports.flatMap(report => report?.evidence ?? []).filter(item => {
    const key = JSON.stringify(item);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
