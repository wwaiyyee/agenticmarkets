"use client";
import type { z } from "zod";
import { deriveRequestStages, type RequestStageStatus } from "@/lib/request-stages";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";

const statusText: Record<RequestStageStatus, string> = {
  SUCCEEDED: "Done", RUNNING: "In progress", WAITING: "Waiting", PARTIAL: "Partly done",
  FAILED: "Failed", NOT_REQUESTED: "Not requested", NOT_STARTED: "Not started",
};

/**
 * Plain, unstyled list of every backend stage and how far this request got. Styling is left to
 * the UI owner; `data-stage` / `data-status` mirror the backend values exactly for styling and tests.
 */
export function RequestStageTracker({ state }: { state: z.infer<typeof TradeAnalysisStatusSchema> }) {
  const { stages, current, summary } = deriveRequestStages(state);
  return <section className="panel demo-detail" aria-label="Request progress">
    <h2>Request status</h2>
    <p role="status">{summary}</p>
    <ol>
      {stages.map(stage => <li key={stage.id} data-stage={stage.id} data-status={stage.status} data-source={stage.source} aria-current={current?.id === stage.id ? "step" : undefined}>
        <strong>{stage.label}</strong>: {statusText[stage.status]}
        {stage.status !== "NOT_STARTED" && <> — {stage.detail}</>}
        {stage.updatedAt && <> <time dateTime={stage.updatedAt}>({new Date(stage.updatedAt).toLocaleTimeString()})</time></>}
      </li>)}
    </ol>
  </section>;
}
