/**
 * Brier Score Calculation for Prediction Evaluation
 * 
 * Brier score = (p/10000 - outcome)²
 * where:
 * - p is probability in basis points (0-10000)
 * - outcome is 0 or 1 (binary)
 * 
 * Lower scores are better (perfect prediction = 0, worst = 1)
 */

import "server-only";

export interface BrierScoreInput {
  /** Probability in basis points (0-10000) */
  probabilityBps: number;
  /** Binary outcome: 0 or 1 */
  outcome: 0 | 1;
}

export interface BrierScoreResult {
  /** Raw Brier score (0-1, lower is better) */
  score: number;
  /** Probability as decimal (0-1) */
  probability: number;
  /** Binary outcome */
  outcome: 0 | 1;
  /** Correctly predicted? */
  correct: boolean;
}

/**
 * Calculate Brier score for a single prediction
 * @throws Error if probabilityBps out of range
 */
export function calculateBrierScore(input: BrierScoreInput): BrierScoreResult {
  const { probabilityBps, outcome } = input;

  if (!Number.isInteger(probabilityBps) || probabilityBps < 0 || probabilityBps > 10000) {
    throw new Error(`Invalid probability: ${probabilityBps} (must be integer 0-10000)`);
  }

  if (outcome !== 0 && outcome !== 1) {
    throw new Error(`Invalid outcome: ${outcome} (must be 0 or 1)`);
  }

  const probability = probabilityBps / 10000;
  const score = Math.pow(probability - outcome, 2);
  
  // Prediction is "correct" if it's closer to the outcome than 50/50
  const correct = (outcome === 1 && probability > 0.5) || (outcome === 0 && probability <= 0.5);

  return {
    score,
    probability,
    outcome,
    correct,
  };
}

export interface AggregateBrierScore {
  /** Agent role */
  agent: string;
  /** Number of evaluated predictions */
  count: number;
  /** Average Brier score (0-1, lower is better) */
  averageScore: number | null;
  /** Number of correct predictions (> 50% confidence) */
  correctCount: number;
  /** Accuracy rate (0-1) */
  accuracy: number | null;
  /** Total committed predictions (may be > count if some unavailable) */
  totalCommitted: number;
  /** Number of invalid predictions (deadline passed, bad data) */
  invalidCount: number;
  /** Number of unavailable outcomes */
  unavailableCount: number;
  /** Number of unrevealed predictions */
  unrevealedCount: number;
  /** Coverage: evaluated / (evaluated + invalid + unavailable + unrevealed) */
  coverage: number;
}

/**
 * Aggregate Brier scores for an agent across multiple predictions
 */
export function aggregateBrierScores(
  agent: string,
  evaluatedScores: BrierScoreResult[],
  counts: {
    totalCommitted: number;
    invalidCount: number;
    unavailableCount: number;
    unrevealedCount: number;
  }
): AggregateBrierScore {
  const count = evaluatedScores.length;
  const averageScore = count > 0 
    ? evaluatedScores.reduce((sum, s) => sum + s.score, 0) / count 
    : null;
  const correctCount = evaluatedScores.filter(s => s.correct).length;
  const accuracy = count > 0 ? correctCount / count : null;
  
  const classified = count + counts.invalidCount + counts.unavailableCount + counts.unrevealedCount;
  if (Object.values(counts).some(value => !Number.isSafeInteger(value) || value < 0) || classified > counts.totalCommitted) throw new Error("Invalid coverage counts");
  const coverage = counts.totalCommitted > 0 ? count / counts.totalCommitted : 0;

  return {
    agent,
    count,
    averageScore,
    correctCount,
    accuracy,
    totalCommitted: counts.totalCommitted,
    invalidCount: counts.invalidCount,
    unavailableCount: counts.unavailableCount,
    unrevealedCount: counts.unrevealedCount,
    coverage,
  };
}

/** Canonical decimal for exact basis-point squared error (no floating-point rounding). */
export function calculateBrierScoreDecimal(input: BrierScoreInput): string {
  calculateBrierScore(input); // Validate both inputs.
  const error = BigInt(input.probabilityBps) - BigInt(input.outcome) * 10000n;
  const numerator = error * error;
  return `${numerator / 100000000n}.${(numerator % 100000000n).toString().padStart(8, "0")}`;
}
