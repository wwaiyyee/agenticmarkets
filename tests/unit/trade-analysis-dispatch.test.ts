import { beforeEach, expect, it, vi } from "vitest";
vi.mock("workflow/api", () => ({ start: vi.fn() }));
vi.mock("workflow/errors", () => ({ HookConflictError: { is: (error: unknown) => error === "test-only-conflict" } }));
vi.mock("@/workflows/trade-analysis", () => ({ tradeAnalysisWorkflow: vi.fn() }));
import { start } from "workflow/api";
import { dispatchTradeAnalysis } from "@/lib/trade-analysis-dispatch";
beforeEach(() => { vi.mocked(start).mockReset(); });
it("passes only the opaque record ID and admits at most one run per request key", async () => {
  vi.mocked(start).mockResolvedValue({ runId: "test-only-run" } as Awaited<ReturnType<typeof start>>);
  const id = "a".repeat(64);
  await dispatchTradeAnalysis(id);
  expect(vi.mocked(start).mock.calls[0].slice(1)).toEqual([[id], { hook: { token: `read-only-analysis:${id}`, minRetention: "30 days" } }]);
  vi.mocked(start).mockRejectedValue("test-only-conflict");
  await expect(dispatchTradeAnalysis(id)).resolves.toBeUndefined();
  vi.mocked(start).mockRejectedValue(new Error("test-only queue outage"));
  let failure: unknown;
  try { await dispatchTradeAnalysis(id); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(Error);
  expect((failure as Error).message).toBe("test-only queue outage");
});
