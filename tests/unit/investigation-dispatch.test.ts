import { beforeEach, expect, it, vi } from "vitest";
const start = vi.hoisted(() => vi.fn());
vi.mock("workflow/api", () => ({ start }));
vi.mock("@/workflows/investigation", () => ({ investigationWorkflow: async () => undefined }));
import { dispatchInvestigation } from "@/lib/investigation-dispatch";
beforeEach(() => vi.clearAllMocks());
it("awaits admission using an opaque ID and stable hook token", async () => {
  start.mockResolvedValueOnce({});
  const id = "00000000-0000-4000-8000-000000000001";
  await dispatchInvestigation(id);
  expect(start.mock.calls[0].slice(1)).toEqual([[id], { hook: { token: `investigation:${id}`, minRetention: "30 days" } }]);
});
it("propagates uncertain admission instead of launching another inline worker", async () => {
  start.mockRejectedValueOnce(new Error("test-only admission outage"));
  await expect(dispatchInvestigation("opaque-id")).rejects.toThrow("admission outage");
  expect(start).toHaveBeenCalledOnce();
});
