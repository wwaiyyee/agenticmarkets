import { expect, it, vi } from "vitest";
import type { Collection, Document } from "mongodb";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/mongodb", () => ({ COLLECTIONS: {}, getCollection: vi.fn() }));
import { loadRunCosts } from "@/lib/run-costs";

const id = "a".repeat(64);
function sources(forecastEventId: string | undefined, events: Document[]) {
  const find = vi.fn(() => ({ toArray: async () => events }));
  return {
    find,
    sources: {
      investigations: async () => ({ findOne: async () => (forecastEventId ? { privateForecast: { receipt: { eventId: forecastEventId } } } : null) }) as unknown as Collection<Document>,
      auditEvents: async () => ({ find }) as unknown as Collection<Document>,
    },
  };
}

it("sums the verified fees of the forecast and decision records only", async () => {
  const { find, sources: s } = sources("prediction-committed:prediction:p1", [{ chargedFeeTinybars: 660965 }, { chargedFeeTinybars: "660965" }]);
  expect(await loadRunCosts(id, s)).toEqual({ hcsMessages: 2, hcsFeeTinybars: "1321930" });
  expect(find).toHaveBeenCalledWith({ eventId: { $in: [`decision-finalized:${id}`, "prediction-committed:prediction:p1"] }, state: "VERIFIED" }, { projection: { chargedFeeTinybars: 1 } });
});

it("reports zero records when nothing was verified, and ignores malformed fees", async () => {
  expect(await loadRunCosts(id, sources(undefined, []).sources)).toEqual({ hcsMessages: 0, hcsFeeTinybars: "0" });
  expect(await loadRunCosts(id, sources(undefined, [{ chargedFeeTinybars: "abc" }, {}]).sources)).toEqual({ hcsMessages: 0, hcsFeeTinybars: "0" });
});
