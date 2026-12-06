import { beforeEach, expect, it, vi } from "vitest";
const deps = vi.hoisted(() => ({
  reject: vi.fn(async () => undefined),
  approve: vi.fn(async () => undefined),
  load: vi.fn(async () => ({ state: "COMPLETED", policy: { decision: "REVIEW" } })),
  session: vi.fn(async () => ({ address: `0x${"1".repeat(40)}` })),
  recordDecision: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ createAuthHandlers: () => ({ getSessionFromRequest: deps.session }) }));
vi.mock("@/lib/config", () => ({ loadServerConfig: () => ({ APP_ORIGIN: "https://aura.test" }) }));
vi.mock("@/lib/rate-limit", () => ({ mongoRateLimiter: { consume: async () => ({ allowed: true }) } }));
vi.mock("@/lib/mongodb", () => ({ COLLECTIONS: { investigations: "investigations" }, getCollection: async () => ({}) }));
vi.mock("@/lib/investigation-store", () => ({ createInvestigationStore: () => deps }));
vi.mock("@/lib/services", () => ({ createServiceRegistry: () => ({ web3: { recordDecision: deps.recordDecision } }) }));
import { POST } from "@/app/api/investigations/[id]/approve/route";
import { POST as reject } from "@/app/api/investigations/[id]/reject/route";
import { POST as swap } from "@/app/api/investigations/[id]/swap/route";
beforeEach(() => vi.clearAllMocks());
function request(origin = "https://aura.test") { return new Request("https://aura.test/api/investigations/id/approve", { method: "POST", headers: { origin }, body: "{}" }); }
it("acknowledges review without upgrading REVIEW to execution permission or submitting HCS", async () => {
  const response = await POST(request(), { params: Promise.resolve({ id: "id" }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ approved: true, canExecute: false, auditReceipt: null });
  expect(deps.approve).toHaveBeenCalledOnce();
  expect(deps.recordDecision).not.toHaveBeenCalled();
});
it("rejects cross-origin review without changing the record", async () => {
  expect((await POST(request("https://other.test"), { params: Promise.resolve({ id: "id" }) })).status).toBe(403);
  expect(deps.approve).not.toHaveBeenCalled();
});

it("declines locally and prevents legacy review from bypassing the swap proof guard", async () => {
  const context = { params: Promise.resolve({ id: "id" }) };
  expect((await reject(request(), context)).status).toBe(200);
  expect(deps.reject).toHaveBeenCalledOnce();
  const response = await swap(request(), context);
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ executionEligible: false });
  expect(deps.recordDecision).not.toHaveBeenCalled();
});
