import { describe, it, expect } from "vitest";
import { calculateBrierScore, aggregateBrierScores, calculateBrierScoreDecimal } from "@/modules/ai/reputation/brier-score";

describe("Brier Score Calculation", () => {
  describe("calculateBrierScore", () => {
    it("known vector 1: p=0.75, outcome=1 → score=0.0625", () => {
      const result = calculateBrierScore({ probabilityBps: 7500, outcome: 1 });
      expect(result.score).toBeCloseTo(0.0625, 10);
      expect(result.probability).toBe(0.75);
      expect(result.outcome).toBe(1);
      expect(result.correct).toBe(true); // 75% confidence, outcome was 1
    });

    it("known vector 2: p=0.75, outcome=0 → score=0.5625", () => {
      const result = calculateBrierScore({ probabilityBps: 7500, outcome: 0 });
      expect(result.score).toBeCloseTo(0.5625, 10);
      expect(result.probability).toBe(0.75);
      expect(result.outcome).toBe(0);
      expect(result.correct).toBe(false); // 75% confidence in wrong direction
    });

    it("perfect prediction: p=1.0, outcome=1 → score=0", () => {
      const result = calculateBrierScore({ probabilityBps: 10000, outcome: 1 });
      expect(result.score).toBe(0);
      expect(result.correct).toBe(true);
    });

    it("worst prediction: p=1.0, outcome=0 → score=1", () => {
      const result = calculateBrierScore({ probabilityBps: 10000, outcome: 0 });
      expect(result.score).toBe(1);
      expect(result.correct).toBe(false);
    });

    it("neutral prediction: p=0.5, outcome=1 → score=0.25", () => {
      const result = calculateBrierScore({ probabilityBps: 5000, outcome: 1 });
      expect(result.score).toBe(0.25);
      expect(result.correct).toBe(false); // Not > 50%, so not "correct"
    });

    it("low confidence correct: p=0.1, outcome=0 → score=0.01", () => {
      const result = calculateBrierScore({ probabilityBps: 1000, outcome: 0 });
      expect(result.score).toBeCloseTo(0.01, 10);
      expect(result.correct).toBe(true); // ≤ 50%, outcome was 0
    });

    it("throws on invalid probability (negative)", () => {
      expect(() => calculateBrierScore({ probabilityBps: -1, outcome: 1 })).toThrow("Invalid probability");
    });

    it("throws on invalid probability (> 10000)", () => {
      expect(() => calculateBrierScore({ probabilityBps: 10001, outcome: 1 })).toThrow("Invalid probability");
    });

    it("throws on invalid probability (non-integer)", () => {
      expect(() => calculateBrierScore({ probabilityBps: 7500.5, outcome: 1 })).toThrow("Invalid probability");
    });

    it("throws on invalid outcome", () => {
      expect(() => calculateBrierScore({ probabilityBps: 7500, outcome: 2 as unknown as 0 | 1 })).toThrow("Invalid outcome");
    });
  });

  describe("aggregateBrierScores", () => {
    it("aggregates multiple predictions correctly", () => {
      const scores = [
        { score: 0.0625, probability: 0.75, outcome: 1 as const, correct: true },
        { score: 0.5625, probability: 0.75, outcome: 0 as const, correct: false },
        { score: 0.01, probability: 0.1, outcome: 0 as const, correct: true },
      ];

      const result = aggregateBrierScores("market", scores, {
        totalCommitted: 10,
        invalidCount: 2,
        unavailableCount: 3,
        unrevealedCount: 2,
      });

      expect(result.agent).toBe("market");
      expect(result.count).toBe(3);
      expect(result.averageScore).toBeCloseTo((0.0625 + 0.5625 + 0.01) / 3, 10);
      expect(result.correctCount).toBe(2);
      expect(result.accuracy).toBeCloseTo(2 / 3, 10);
      expect(result.totalCommitted).toBe(10);
      expect(result.invalidCount).toBe(2);
      expect(result.unavailableCount).toBe(3);
      expect(result.unrevealedCount).toBe(2);
      expect(result.coverage).toBeCloseTo(3 / 10, 10); // 3 evaluated out of 10 total
    });

    it("handles empty evaluations", () => {
      const result = aggregateBrierScores("security", [], {
        totalCommitted: 5,
        invalidCount: 2,
        unavailableCount: 2,
        unrevealedCount: 1,
      });

      expect(result.count).toBe(0);
      expect(result.averageScore).toBeNull();
      expect(result.accuracy).toBeNull();
      expect(result.coverage).toBe(0);
    });

    it("calculates coverage correctly", () => {
      const scores = [
        { score: 0.25, probability: 0.5, outcome: 1 as const, correct: false },
      ];

      const result = aggregateBrierScores("liquidity", scores, {
        totalCommitted: 5,
        invalidCount: 1,
        unavailableCount: 2,
        unrevealedCount: 1,
      });

      // Coverage: 1 evaluated / (1 + 1 + 2 + 1) = 1/5
      expect(result.coverage).toBe(0.2);
    });
  });
});

it("serializes exact Brier decimals and includes pending forecasts in coverage", () => {
  expect(calculateBrierScoreDecimal({ probabilityBps: 1, outcome: 0 })).toBe("0.00000001");
  expect(calculateBrierScoreDecimal({ probabilityBps: 7500, outcome: 1 })).toBe("0.06250000");
  const score = calculateBrierScore({ probabilityBps: 7500, outcome: 1 });
  expect(aggregateBrierScores("market", [score], { totalCommitted: 10, invalidCount: 0, unavailableCount: 0, unrevealedCount: 0 }).coverage).toBe(0.1);
  expect(() => aggregateBrierScores("market", [score], { totalCommitted: 0, invalidCount: 0, unavailableCount: 0, unrevealedCount: 0 })).toThrow("Invalid coverage");
});
