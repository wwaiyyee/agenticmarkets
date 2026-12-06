/**
 * Investigation Progress Reporter
 *
 * Provides real-time progress updates throughout the investigation workflow
 * Maps workflow stages to percentages and detailed status messages
 */

import "server-only";
import type { InvestigationStore } from "./investigation-store";
import type { StageProgress as ProgressUpdate, } from "./investigation-progress";

// Map stages to progress percentages
const STAGE_PROGRESS: Record<string, number> = {
  discover_ens: 5,
  snapshot: 15,
  market: 20,
  security: 25,
  liquidity: 30,
  merge: 35,
  sign: 40,
  commit: 45,
  redteam: 55,
  simulation: 65,
  decision: 75,
  policy: 85,
  approval: 90,
  complete: 100,
};



/**
 * Create progress reporter for an investigation
 */
export function createProgressReporter(
  investigationId: string,
  userAddress: string,
  store: InvestigationStore
): (stage: string, update: ProgressUpdate) => Promise<void> {
  return async (stage: string, update: ProgressUpdate) => {
    const progress = STAGE_PROGRESS[stage] || undefined;

    await store.updateStageProgress(
      investigationId,
      userAddress,
      stage,
      update,
      progress
    );
  };
}

/**
 * Helper to create standard progress updates
 */
export function createProgressUpdate(
  status: "RUNNING" | "SUCCEEDED" | "PARTIAL" | "FAILED",
  detail: string
): ProgressUpdate {
  return {
    status,
    updatedAt: new Date().toISOString(),
    detail,
  };
}

/**
 * Standard progress messages for each stage
 */
export const PROGRESS_MESSAGES = {
  discover_ens: {
    running: "Discovering ENS agent identities...",
    succeeded: "Loaded 6 agent identities with signing addresses",
    failed: "Failed to discover ENS agents",
  },
  snapshot: {
    running: "Collecting market snapshot from providers...",
    succeeded: "Market observations collected and validated",
    failed: "Failed to collect market data",
  },
  market: {
    running: "Market agent analyzing price action and technical indicators...",
    succeeded: "Market report complete with risk score and prediction",
    failed: "Market analysis unavailable",
  },
  security: {
    running: "Security agent verifying contract and permissions...",
    succeeded: "Security verification complete",
    failed: "Security analysis unavailable",
  },
  liquidity: {
    running: "Liquidity agent analyzing pool depth and signing report...",
    succeeded: "Liquidity report verified with ENS signature",
    failed: "Liquidity analysis unavailable",
  },
  merge: {
    running: "Merging specialist findings and validating consistency...",
    succeeded: "All specialist reports merged successfully",
    failed: "Failed to merge specialist reports",
  },
  sign: {
    running: "Signing agent reports with EIP-712 signatures...",
    succeeded: "All reports signed and verified",
    failed: "Failed to sign reports",
  },
  commit: {
    running: "Committing market prediction to Hedera Consensus Service...",
    succeeded: (topicId: string, sequence: string) => `Prediction committed to HCS topic ${topicId}, sequence ${sequence}`,
    failed: "Failed to commit prediction to HCS",
  },
  redteam: {
    running: "Red-team agent checking for contradictions and missing evidence...",
    succeeded: "Red-team review complete, no critical issues found",
    partial: "Red-team identified missing evidence, proceeding with review",
    failed: "Red-team analysis unavailable",
  },
  simulation: {
    running: "Running deterministic stress scenarios...",
    succeeded: (passed: number, total: number) => `Stress testing complete: ${passed}/${total} scenarios passed`,
    failed: "Scenario simulation unavailable",
  },
  decision: {
    running: "Decision agent synthesizing consensus across all reports...",
    succeeded: "Final agent consensus calculated",
    failed: "Decision synthesis unavailable",
  },
  policy: {
    running: "Evaluating deterministic policy with weighted risk calculation...",
    succeeded: (decision: string, score?: number) =>
      `Policy decision: ${decision}${score !== undefined ? ` (risk score: ${score}/100)` : ''}`,
    failed: "Policy evaluation failed",
  },
  approval: {
    running: "Recording final decision to HCS audit trail...",
    succeeded: (topicId: string, sequence: string) => `Decision recorded to HCS topic ${topicId}, sequence ${sequence}`,
    failed: "Failed to record decision to HCS",
  },
};

/**
 * Type for the investigation store
 */
export type { InvestigationStore } from "./investigation-store";
