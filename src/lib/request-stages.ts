import type { z } from "zod";
import { FLOW_STAGES, type FlowStage, type StageProgress } from "./investigation-progress";
import type { TradeAnalysisStatusSchema } from "./trade-analysis-schema";

/**
 * Frontend ↔ backend contract for "how far did my request get".
 *
 * Source of truth: the backend's FLOW_STAGES list and the `progress.<stage>` entries it saves on
 * the investigation record (returned by GET /api/investigations/[id]). Status words are the
 * backend's own StageProgress values, plus NOT_STARTED when nothing has been written yet. Only
 * `review` and `execution` fall back to the stored review/continuation when no progress entry
 * exists. No status is invented: a stage with no backend data stays NOT_STARTED.
 */
export type RequestStageStatus = StageProgress["status"] | "NOT_STARTED";
export type RequestStage = {
  id: FlowStage;
  label: string;
  status: RequestStageStatus;
  detail: string;
  updatedAt?: string;
  /** Which backend field produced this row, so mismatches are easy to trace. */
  source: "progress" | "review" | "continuation" | "none";
};
export type RequestStageView = { stages: RequestStage[]; current: RequestStage | null; summary: string };

type State = z.infer<typeof TradeAnalysisStatusSchema>;

function fallback(id: FlowStage, state: State): Pick<RequestStage, "status" | "detail" | "updatedAt" | "source"> | null {
  if (id === "review") {
    if (state.review) return { status: "SUCCEEDED", detail: `${state.review.decision === "APPROVE" ? "Approved" : "Declined"} by you.`, updatedAt: state.review.reviewedAt, source: "review" };
    if (state.status === "COMPLETED") return { status: "WAITING", detail: "Waiting for your review of the saved result.", source: "review" };
  }
  if (id === "execution" && state.continuation) {
    const { status, reasons, updatedAt } = state.continuation;
    const map: Record<typeof status, Pick<RequestStage, "status" | "detail">> = {
      QUEUED: { status: "RUNNING", detail: "Approval workflow queued." },
      RUNNING: { status: "RUNNING", detail: "Approval workflow is checking policy, proofs and guards." },
      PREPARED: { status: "WAITING", detail: "Swap prepared. Sign it in MetaMask." },
      CONFIRMED: { status: "SUCCEEDED", detail: "Swap confirmed and verified." },
      FAILED: { status: "FAILED", detail: reasons[0] ?? "Swap failed." },
      UNKNOWN: { status: "WAITING", detail: reasons[0] ?? "Outcome uncertain; reconcile the original intent." },
      INELIGIBLE: { status: "WAITING", detail: reasons[0] ?? "Execution withheld by policy, proof or guard checks." },
      DECLINED: { status: "NOT_REQUESTED", detail: "You declined; no swap requested." },
      REVIEWED: { status: "NOT_REQUESTED", detail: "No swap requested." },
    };
    return { ...map[status], updatedAt, source: "continuation" };
  }
  return null;
}

export function deriveRequestStages(state: State): RequestStageView {
  const stages: RequestStage[] = FLOW_STAGES.map(({ id, label }) => {
    const saved = state.progress?.[id];
    if (saved) return { id, label, status: saved.status, detail: saved.detail, updatedAt: saved.updatedAt, source: "progress" };
    const derived = fallback(id, state);
    if (derived) return { id, label, ...derived };
    return { id, label, status: "NOT_STARTED", detail: "No update from the backend yet.", source: "none" };
  });
  const current = stages.find(stage => stage.status === "RUNNING") ?? stages.find(stage => stage.status === "FAILED")
    ?? stages.find(stage => stage.status === "WAITING") ?? null;
  const summary = state.status === "ERROR" ? `Analysis stopped: ${state.error ?? "interrupted. No swap was submitted."}`
    : current ? `Current stage: ${current.label} — ${current.detail}`
    : state.status === "RUNNING" ? "Analysis is starting."
    : "No stage is running or waiting.";
  return { stages, current, summary };
}
