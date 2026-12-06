import { expect, it, vi } from "vitest";
import type { Collection } from "mongodb";
import { createInvestigationStore } from "@/lib/investigation-store";
import { unavailable } from "@/modules/ai/agents/report";

it("checkpoints validated public reports by owner without copying private graph state", async () => {
  const updateOne = vi.fn(async () => ({ acknowledged: true, matchedCount: 1 }));
  const store = createInvestigationStore({ updateOne } as unknown as Collection);
  const state = { tokenSymbol: "TEST", tokenAddress: "0.0.123", chainId: 296, errors: [], analysisAt: "2026-12-06T01:00:00Z" };
  const report = unavailable("market", "Provider unavailable", state);
  await store.saveReports("investigation-id", "0xABC", { ...state, marketReport: report, observations: {} });
  const [filter, update] = updateOne.mock.calls[0] as unknown as [Record<string, unknown>, { $set: Record<string, unknown> }];
  expect(filter).toMatchObject({ kind: "INVESTIGATION_V1", investigationId: "investigation-id", userAddress: "0xabc" });
  expect(update.$set.marketReport).toEqual(report);
  expect(update.$set).not.toHaveProperty("observations");
  expect(update.$set).not.toHaveProperty("tokenSymbol");
  await expect(store.saveReports("investigation-id", "0xABC", { marketReport: { ...report, role: "security" } })).rejects.toThrow("role mismatch");
  expect(updateOne).toHaveBeenCalledOnce();
});

it("does not silently continue when a report checkpoint was not stored", async () => {
  const store = createInvestigationStore({ updateOne: async () => ({ acknowledged: true, matchedCount: 0 }) } as unknown as Collection);
  await expect(store.saveReports("missing", "owner", {})).rejects.toThrow("checkpoint was not stored");
});
