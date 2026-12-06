import "server-only";
import type { ENSService, Web3Service } from "@/shared/interfaces";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { AgentIdentitySchema, EvaluationResultSchema, VerificationResultSchema } from "@/shared/schemas";
import type { EvaluationResult, SignedPrediction, VerificationResult } from "@/shared/types";
import { observeOutcome, type PriceObserver } from "./outcome-observation";

export class EvaluationUnavailableError extends Error {
  constructor() { super("Prediction evaluation requires verified original payload, historical identity and outcome adapters"); }
}
export interface EvaluationDependencies {
  web3Service: Pick<Web3Service, "revealPrediction">;
  ensService?: Pick<ENSService, "resolveAgentAt">;
  /** Must verify the original report body, signature/domain, nonce and forecast binding from trusted storage. */
  verifyOriginalPrediction?: (signed: SignedPrediction, proof: VerificationResult) => Promise<boolean>;
  priceObserver: PriceObserver;
  now?: () => number;
}

/** No publishing here: persist the immutable evaluation before the separate HCS outbox side effect. */
export async function evaluatePrediction(predictionId: string, deps: EvaluationDependencies): Promise<EvaluationResult> {
  const now = deps.now ?? Date.now;
  let proof: VerificationResult;
  try { proof = VerificationResultSchema.parse(await deps.web3Service.revealPrediction(predictionId)); }
  catch { throw new EvaluationUnavailableError(); }
  const signed = proof.revealedPayload;
  if (proof.predictionId !== predictionId || !signed || signed.prediction.predictionId !== predictionId ||
      proof.provenance !== "LIVE" || signed.prediction.provenance !== "LIVE" || signed.prediction.agent.provenance !== "LIVE" ||
      proof.commitmentReceipt.provenance !== "LIVE" || proof.commitmentReceipt.state !== "VERIFIED" || proof.commitmentReceipt.eventType !== "PREDICTION_COMMITTED") {
    throw new EvaluationUnavailableError();
  }
  const prediction = signed.prediction;
  const identitySnapshot = AgentIdentitySchema.parse(prediction.agent);
  const evaluatedAt = new Date(now()).toISOString();
  const result = (status: EvaluationResult["status"], brierScore: string | null, evidence: unknown) => EvaluationResultSchema.parse({
    evaluationId: `evaluation:${sha256Hex(predictionId)}`, predictionId, status, brierScore, identitySnapshot, evaluatedAt,
    evidenceDigest: sha256Hex(canonicalizeJson(evidence)), provenance: "LIVE",
    coverage: { totalCommitted: 1, evaluated: Number(status === "EVALUATED"), invalid: Number(status === "INVALID"), unavailable: Number(status === "OUTCOME_UNAVAILABLE"), unrevealed: Number(status === "EXPIRED_UNREVEALED") },
  });
  if (now() < Date.parse(prediction.observationEnd)) throw new EvaluationUnavailableError();
  if (!proof.hashMatches || !proof.timestampValid || proof.signatureValid === false || proof.finalStatus === "INVALID" ||
      signed.predictionHash !== sha256Hex(canonicalizeJson(prediction))) return result("INVALID", null, proof);
  if (proof.finalStatus === "EXPIRED_UNREVEALED") return result("EXPIRED_UNREVEALED", null, proof);
  if (!deps.ensService || !deps.verifyOriginalPrediction) throw new EvaluationUnavailableError();
  try {
    const historical = AgentIdentitySchema.parse(await deps.ensService.resolveAgentAt(identitySnapshot.ensName, identitySnapshot.resolvedAtBlock));
    if (canonicalizeJson(historical) !== canonicalizeJson(identitySnapshot)) return result("INVALID", null, proof);
    if (!await deps.verifyOriginalPrediction(signed, proof)) return result("INVALID", null, proof);
  } catch { throw new EvaluationUnavailableError(); }
  const outcome = await observeOutcome(prediction, deps.priceObserver, now);
  if (outcome.status !== "VALID" || outcome.binaryOutcome === null) return result(outcome.status === "INVALID" ? "INVALID" : "OUTCOME_UNAVAILABLE", null, { proof, outcome });
  // Integer squared error has at most eight decimal places for probability in basis points.
  const errorBps = BigInt(prediction.pBps) - BigInt(outcome.binaryOutcome) * 10000n;
  const numerator = errorBps * errorBps;
  const score = `${numerator / 100000000n}.${(numerator % 100000000n).toString().padStart(8, "0")}`;
  return result("EVALUATED", score, { proof, outcome });
}

/** Deterministic selection; a successful score is immutable and duplicate attempts cannot inflate coverage. */
export function deduplicateEvaluations(evaluations: EvaluationResult[]): EvaluationResult[] {
  const selected = new Map<string, EvaluationResult>();
  const sorted = [...evaluations].map(value => EvaluationResultSchema.parse(value)).sort((a, b) => a.evaluatedAt.localeCompare(b.evaluatedAt) || a.evaluationId.localeCompare(b.evaluationId));
  for (const value of sorted) {
    const previous = selected.get(value.predictionId);
    if (!previous || previous.status !== "EVALUATED") selected.set(value.predictionId, value);
  }
  return [...selected.values()];
}
