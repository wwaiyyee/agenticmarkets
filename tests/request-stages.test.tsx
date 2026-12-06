import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { z } from "zod";
import { RequestStageTracker } from "@/components/RequestStageTracker";
import { FLOW_STAGES } from "@/lib/investigation-progress";
import { deriveRequestStages } from "@/lib/request-stages";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";

type State = z.infer<typeof TradeAnalysisStatusSchema>;
const id = "a".repeat(64), at = "2026-12-06T10:00:00.000Z";
const base = (overrides: Partial<State> = {}) => ({ investigationId: id, status: "RUNNING", ...overrides }) as State;
afterEach(cleanup);

it("lists exactly the backend FLOW_STAGES, in backend order", () => {
  const { stages } = deriveRequestStages(base());
  expect(stages.map(stage => stage.id)).toEqual(FLOW_STAGES.map(stage => stage.id));
  expect(stages.map(stage => stage.label)).toEqual(FLOW_STAGES.map(stage => stage.label));
  expect(stages.every(stage => stage.status === "NOT_STARTED" && stage.source === "none")).toBe(true);
});

it("passes saved progress through unchanged and points at the running stage", () => {
  const view = deriveRequestStages(base({ progress: {
    discovery: { status: "SUCCEEDED", updatedAt: at, detail: "6 of 6 configured identities resolved." },
    quote: { status: "FAILED", updatedAt: at, detail: "Quote unavailable." },
    market: { status: "RUNNING", updatedAt: at, detail: "Reading candles." },
  } }));
  const byId = Object.fromEntries(view.stages.map(stage => [stage.id, stage]));
  expect(byId.discovery).toMatchObject({ status: "SUCCEEDED", detail: "6 of 6 configured identities resolved.", source: "progress", updatedAt: at });
  expect(byId.quote.status).toBe("FAILED");
  expect(view.current?.id).toBe("market");
  expect(view.summary).toBe("Current stage: Market agent — Reading candles.");
});

it("falls back only for review and execution, from the stored review and continuation", () => {
  const waiting = deriveRequestStages(base({ status: "COMPLETED" }));
  expect(waiting.stages.find(stage => stage.id === "review")).toMatchObject({ status: "WAITING", source: "review" });
  expect(waiting.current?.id).toBe("review");
  const prepared = deriveRequestStages(base({ status: "COMPLETED",
    review: { resultDigest: "b".repeat(64), decision: "APPROVE", authorizeAudit: true, authorizeExecution: true, reviewedAt: at },
    continuation: { status: "PREPARED", updatedAt: at, reasons: [] } }));
  expect(prepared.stages.find(stage => stage.id === "review")).toMatchObject({ status: "SUCCEEDED", detail: "Approved by you.", source: "review" });
  expect(prepared.stages.find(stage => stage.id === "execution")).toMatchObject({ status: "WAITING", detail: "Swap prepared. Sign it in MetaMask.", source: "continuation" });
  const blocked = deriveRequestStages(base({ status: "COMPLETED", continuation: { status: "INELIGIBLE", updatedAt: at, reasons: ["Deterministic policy did not approve execution."] } }));
  expect(blocked.stages.find(stage => stage.id === "execution")?.detail).toBe("Deterministic policy did not approve execution.");
  // Saved progress always wins over the fallback.
  const saved = deriveRequestStages(base({ status: "COMPLETED", progress: { execution: { status: "SUCCEEDED", updatedAt: at, detail: "Guarded execution receipt: CONFIRMED." } },
    continuation: { status: "PREPARED", updatedAt: at, reasons: [] } }));
  expect(saved.stages.find(stage => stage.id === "execution")).toMatchObject({ status: "SUCCEEDED", source: "progress" });
});

it("reports a stopped analysis with the backend error", () => {
  expect(deriveRequestStages(base({ status: "ERROR", error: "Analysis failed. No transaction was submitted." })).summary)
    .toBe("Analysis stopped: Analysis failed. No transaction was submitted.");
});

it("renders one row per stage with backend values in data attributes and marks the current step", () => {
  render(<RequestStageTracker state={base({ progress: { sources: { status: "WAITING", updatedAt: at, detail: "2 validated provider observations collected." } } })} />);
  const rows = screen.getAllByRole("listitem");
  expect(rows).toHaveLength(FLOW_STAGES.length);
  const sources = rows.find(row => row.dataset.stage === "sources")!;
  expect(sources.dataset.status).toBe("WAITING");
  expect(sources.dataset.source).toBe("progress");
  expect(sources.getAttribute("aria-current")).toBe("step");
  expect(sources.textContent).toMatch(/Collect provider evidence: Waiting — 2 validated provider observations collected\./);
  expect(rows.find(row => row.dataset.stage === "evaluation")!.dataset.status).toBe("NOT_STARTED");
});
