import { afterEach, expect, it, vi } from "vitest";

import { GET } from "@/app/api/agents/route";
import { readEnsRoster } from "@/modules/ens/readRoster";
import { AgentRoleSchema } from "@/shared/schemas";
import type { AgentIdentity, AgentRole } from "@/shared/types";

vi.mock("@/modules/ens/readRoster", () => ({ readEnsRoster: vi.fn() }));
// Reputation is loaded per resolved identity; storage is out of scope for this route test.
vi.mock("@/lib/agent-reputation", () => ({ loadAgentReputation: vi.fn(async () => ({ status: "AVAILABLE", committed: 0, evaluated: 0, pending: 0, invalid: 0, unavailable: 0, unrevealed: 0, averageBrierScore: null, coverage: 0 })) }));
const reputation = { status: "AVAILABLE", committed: 0, evaluated: 0, pending: 0, invalid: 0, unavailable: 0, unrevealed: 0, averageBrierScore: null, coverage: 0 };
const noReputation = { status: "UNAVAILABLE" };
afterEach(() => vi.mocked(readEnsRoster).mockReset());

function identityFor(role: AgentRole): AgentIdentity {
  return {
    ensName: `${role}.aura-demo.eth`,
    role,
    capabilities: ["forecast"],
    version: "1.0.0",
    signingAddress: "0x1111111111111111111111111111111111111111",
    resolverAddress: "0x2222222222222222222222222222222222222222",
    chainId: 11155111,
    resolvedAtBlock: "42",
    blockHash: `0x${"ab".repeat(32)}`,
    provenance: "LIVE",
  };
}

it("returns six resolved identities and prevents response caching", async () => {
  const identities = AgentRoleSchema.options.map(identityFor);
  vi.mocked(readEnsRoster).mockResolvedValue(identities);

  const response = await GET();

  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    status: "RESOLVED",
    agents: identities.map(identity => ({ role: identity.role, status: "RESOLVED", identity, reputation })),
  });
});

it("returns partial data and explicitly marks each unresolved role unavailable", async () => {
  const identity = identityFor("market");
  vi.mocked(readEnsRoster).mockResolvedValue([identity]);

  const response = await GET();

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    status: "PARTIAL",
    agents: AgentRoleSchema.options.map(role => role === identity.role
      ? { role, status: "RESOLVED", identity, reputation }
      : { role, status: "UNAVAILABLE", identity: null, reputation: noReputation }),
  });
});

it("returns HTTP 503 and no fabricated identities when the complete roster is unavailable", async () => {
  vi.mocked(readEnsRoster).mockResolvedValue([]);

  const response = await GET();

  expect(response.status).toBe(503);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({
    status: "UNAVAILABLE",
    agents: AgentRoleSchema.options.map(role => ({ role, status: "UNAVAILABLE", identity: null, reputation: noReputation })),
  });
});

it("omits extra provider fields and rejects fixture and non-Sepolia identities", async () => {
  const publicIdentity = identityFor("market");
  const internalIdentity = { ...publicIdentity, internalData: "private provider metadata" };
  vi.mocked(readEnsRoster).mockResolvedValue([
    internalIdentity,
    { ...identityFor("security"), provenance: "TEST_FIXTURE" },
    { ...identityFor("liquidity"), chainId: 1 },
  ]);

  const response = await GET();
  const result = await response.json();

  expect(result.agents[0]).toEqual({ role: "market", status: "RESOLVED", identity: publicIdentity, reputation });
  expect(result.agents[1]).toEqual({ role: "security", status: "UNAVAILABLE", identity: null, reputation: noReputation });
  expect(result.agents[2]).toEqual({ role: "liquidity", status: "UNAVAILABLE", identity: null, reputation: noReputation });
});
