import { describe, expect, it, vi } from "vitest";
import { runHederaPreflight, TESTNET_MIRROR, TESTNET_RPC } from "../../scripts/hedera/preflight.mjs";

// Provider payloads and credentials below are test-only fixtures.
const config = { HEDERA_ACCOUNT_ID: "0.0.123", HEDERA_PRIVATE_KEY: "test-secret-never-transmit" };
const timestamp = "1733392800.123456789";
const account = { account: config.HEDERA_ACCOUNT_ID, deleted: false, balance: { balance: 123456789, timestamp } };

function transport(options: { rpc?: unknown; supply?: unknown; account?: unknown } = {}) {
  return vi.fn<typeof fetch>(async input => {
    if (input === TESTNET_RPC) return Response.json(options.rpc ?? { jsonrpc: "2.0", id: 1, result: "0x128" });
    if (String(input).endsWith("/network/supply")) return Response.json(options.supply ?? { released_supply: "100", total_supply: "200", timestamp });
    return Response.json(options.account ?? account);
  });
}

describe("read-only Hedera preflight", () => {
  it("checks real response shapes, preserves balance units/time and never transmits credentials", async () => {
    const fetchFn = transport();
    const result = await runHederaPreflight(config, fetchFn);
    expect(result.status).toBe("PASS");
    expect(result.executionAuthorized).toBe(false);
    expect(result.signingKeyVerification).toBe("NOT_PERFORMED");
    expect(result.hcsSubmission).toBe("NOT_PERFORMED");
    expect(result.checks.find(check => check.name === "auditAccount")?.evidence).toEqual({ accountId: "0.0.123", balanceTinybars: "123456789", balanceTimestamp: timestamp });
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([TESTNET_RPC, `${TESTNET_MIRROR}/api/v1/network/supply`, `${TESTNET_MIRROR}/api/v1/accounts/0.0.123?transactions=false`]);
    expect(JSON.parse(String(fetchFn.mock.calls[0][1]?.body))).toEqual({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] });
    for (const [, init] of fetchFn.mock.calls) {
      expect(init?.redirect).toBe("error");
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
    expect(JSON.stringify({ result, calls: fetchFn.mock.calls })).not.toContain(config.HEDERA_PRIVATE_KEY);
  });

  it("still checks public connectivity when account credentials are absent, but remains blocked", async () => {
    const fetchFn = transport();
    const result = await runHederaPreflight({}, fetchFn);
    expect(result.status).toBe("BLOCKED");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(result.checks.filter(check => check.status === "BLOCKED").map(check => check.name)).toEqual(["auditAccount", "auditKeyPresence"]);
  });

  it.each([
    { HEDERA_NETWORK: "mainnet" },
    { HEDERA_MIRROR_URL: "https://mainnet-public.mirrornode.hedera.com" },
    { HEDERA_MIRROR_URL: `${TESTNET_MIRROR}.evil.example` },
    { NEXT_PUBLIC_HEDERA_TESTNET_RPC_URL: "https://mainnet.hashio.io/api" },
    { HEDERA_ACCOUNT_ID: "../123?key=secret" },
    { HEDERA_AGENT_ACCOUNT_ID: "0.0.123" },
    { ENABLE_TESTNET_EXECUTION: "true" },
    { ENABLE_AUTONOMOUS_EXECUTION: "1" },
  ])("rejects unsafe configuration before network requests: %j", async override => {
    const fetchFn = transport();
    const result = await runHederaPreflight({ ...config, ...override }, fetchFn);
    expect(result.status).toBe("BLOCKED");
    expect(result.checks[0].status).toBe("FAIL");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    { jsonrpc: "2.0", id: 1, result: "0x127" },
    { jsonrpc: "2.0", id: 2, result: "0x128" },
    { jsonrpc: "2.0", id: 1, error: { message: config.HEDERA_PRIVATE_KEY } },
    { jsonrpc: "2.0", id: 1, result: "0x128", error: { message: config.HEDERA_PRIVATE_KEY } },
  ])("rejects wrong chains and malformed RPC replies without account lookup", async rpc => {
    const fetchFn = transport({ rpc });
    const result = await runHederaPreflight(config, fetchFn);
    expect(result.checks.find(check => check.name === "rpc")?.status).toBe("FAIL");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain(config.HEDERA_PRIVATE_KEY);
  });

  it.each([
    { ...account, account: "0.0.456" },
    { ...account, deleted: true },
    { ...account, deleted: null },
    { ...account, balance: { balance: -1, timestamp } },
    { ...account, balance: { balance: Number.MAX_SAFE_INTEGER + 1, timestamp } },
    { ...account, balance: { balance: 1, timestamp: "1733392800.123" } },
    { ...account, balance: null },
  ])("rejects invalid account data instead of inventing readiness", async payload => {
    const result = await runHederaPreflight(config, transport({ account: payload }));
    expect(result.status).toBe("BLOCKED");
    expect(result.checks.find(check => check.name === "auditAccount")?.status).toBe("FAIL");
  });

  it("reports an unfunded account as blocked", async () => {
    const result = await runHederaPreflight(config, transport({ account: { ...account, balance: { balance: 0, timestamp } } }));
    expect(result.checks.find(check => check.name === "auditAccount")?.status).toBe("BLOCKED");
  });

  it.each([
    { released_supply: 100, total_supply: 200, timestamp },
    { released_supply: "201", total_supply: "200", timestamp },
    { released_supply: "0", total_supply: "0", timestamp },
  ])("rejects malformed mirror supply replies", async supply => {
    const result = await runHederaPreflight(config, transport({ supply }));
    expect(result.checks.find(check => check.name === "mirror")?.status).toBe("FAIL");
  });

  it.each([404, 429, 500])("does not treat HTTP %i as a successful provider response or retry it", async status => {
    const fetchFn = vi.fn<typeof fetch>(async () => Response.json({ error: config.HEDERA_PRIVATE_KEY }, { status }));
    const result = await runHederaPreflight(config, fetchFn);
    expect(result.status).toBe("BLOCKED");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain(config.HEDERA_PRIVATE_KEY);
  });

  it("sanitizes transport failures and timeout errors", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => { throw new Error(`Timeout: ${config.HEDERA_PRIVATE_KEY}`); });
    const result = await runHederaPreflight(config, fetchFn);
    expect(result.status).toBe("BLOCKED");
    expect(result.checks.filter(check => check.status === "FAIL")).toHaveLength(2);
    expect(JSON.stringify(result)).not.toContain(config.HEDERA_PRIVATE_KEY);
  });
});
