import { pathToFileURL } from "node:url";
import { z } from "zod";

// Public testnet endpoints only. Custom endpoints require a separate review.
export const TESTNET_RPC = "https://testnet.hashio.io/api";
export const TESTNET_MIRROR = "https://testnet.mirrornode.hedera.com";
const TIMEOUT_MS = 8_000;
const AccountId = z.string().regex(/^0\.0\.[1-9]\d{0,18}$/);
const Timestamp = z.string().regex(/^\d+\.\d{9}$/);
const RawAmount = z.string().regex(/^(0|[1-9]\d*)$/);
const RpcResponse = z.object({ jsonrpc: z.literal("2.0"), id: z.literal(1), result: z.string().regex(/^0x[0-9a-fA-F]+$/), error: z.never().optional() });
const SupplyResponse = z.object({ released_supply: RawAmount, total_supply: RawAmount, timestamp: Timestamp });
const AccountResponse = z.object({
  account: AccountId,
  deleted: z.boolean(),
  balance: z.object({ balance: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER), timestamp: Timestamp }),
});

/** @typedef {{name: string, status: "PASS" | "BLOCKED" | "FAIL", detail: string, evidence?: Record<string, string>}} Check */

/**
 * Read-only diagnostic, never an authorization or HCS proof.
 * Secrets are checked for presence only; no key parsing, signing or transmission.
 * @param {Record<string, string | undefined>} env
 * @param {typeof globalThis.fetch} fetchFn
 */
export async function runHederaPreflight(env = process.env, fetchFn = globalThis.fetch) {
  /** @type {Check[]} */
  const checks = [];
  const report = () => ({
    scope: "READ_ONLY_HEDERA_PREFLIGHT",
    network: "hedera-testnet",
    checkedAt: new Date().toISOString(),
    status: checks.every(check => check.status === "PASS") ? "PASS" : "BLOCKED",
    signingKeyVerification: "NOT_PERFORMED",
    hcsSubmission: "NOT_PERFORMED",
    executionAuthorized: false,
    checks,
  });
  const auditId = env.HEDERA_ACCOUNT_ID?.trim();
  const tradingId = env.HEDERA_AGENT_ACCOUNT_ID?.trim();
  const rpc = env.NEXT_PUBLIC_HEDERA_TESTNET_RPC_URL?.trim();
  const mirror = env.HEDERA_MIRROR_URL?.trim();
  const network = env.HEDERA_NETWORK?.trim();
  // Fail before any request if configuration could select another network.
  if ((network && network !== "testnet") ||
      (rpc && rpc !== TESTNET_RPC && rpc !== `${TESTNET_RPC}/`) ||
      (mirror && mirror !== TESTNET_MIRROR && mirror !== `${TESTNET_MIRROR}/`)) {
    checks.push({ name: "configuration", status: "FAIL", detail: "Only the documented public Hedera Testnet endpoints and network are supported by this preflight." });
    return report();
  }
  if ((auditId && !AccountId.safeParse(auditId).success) || (tradingId && !AccountId.safeParse(tradingId).success)) {
    checks.push({ name: "configuration", status: "FAIL", detail: "Configured account IDs must be numeric 0.0.x IDs with a positive account number." });
    return report();
  }
  if (auditId && tradingId === auditId) {
    checks.push({ name: "configuration", status: "FAIL", detail: "Audit payer and autonomous trading account must be separate." });
    return report();
  }
  if ([env.ENABLE_TESTNET_EXECUTION, env.ENABLE_AUTONOMOUS_EXECUTION].some(value => value?.trim() && value.trim() !== "false")) {
    checks.push({ name: "configuration", status: "FAIL", detail: "Keep both execution flags false during this setup stage." });
    return report();
  }
  checks.push({ name: "configuration", status: "PASS", detail: "Testnet endpoints selected; execution disabled. No signing operations are available in this script." });

  /** @param {string} url @param {RequestInit} [init] */
  async function readJson(url, init = {}) {
    const response = await fetchFn(url, { ...init, redirect: "error", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) throw new Error("Provider unavailable");
    return response.json();
  }

  const [rpcCheck, mirrorCheck] = await Promise.all([
    (async () => {
      try {
        const data = RpcResponse.parse(await readJson(TESTNET_RPC, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
        }));
        if (BigInt(data.result) !== 296n) throw new Error("Wrong chain");
        return /** @type {Check} */ ({ name: "rpc", status: "PASS", detail: "RPC returned Hedera Testnet chain ID 296.", evidence: { endpoint: TESTNET_RPC, chainId: "296" } });
      } catch {
        // Never include provider error messages, response bodies or env values.
        return /** @type {Check} */ ({ name: "rpc", status: "FAIL", detail: "RPC request failed, timed out, returned malformed data or reported a different chain." });
      }
    })(),
    (async () => {
      try {
        const data = SupplyResponse.parse(await readJson(`${TESTNET_MIRROR}/api/v1/network/supply`));
        if (BigInt(data.total_supply) === 0n || BigInt(data.released_supply) > BigInt(data.total_supply)) throw new Error("Invalid supply");
        return /** @type {Check} */ ({ name: "mirror", status: "PASS", detail: "Public testnet mirror returned valid supply data. This checks connectivity, not HCS proof or indexing freshness.", evidence: { endpoint: TESTNET_MIRROR, supplyTimestamp: data.timestamp } });
      } catch {
        return /** @type {Check} */ ({ name: "mirror", status: "FAIL", detail: "Mirror request failed, timed out or returned invalid supply data." });
      }
    })(),
  ]);
  checks.push(rpcCheck, mirrorCheck);

  if (!auditId) {
    checks.push({ name: "auditAccount", status: "BLOCKED", detail: "HEDERA_ACCOUNT_ID is missing. No account lookup was attempted." });
  } else if (rpcCheck.status !== "PASS" || mirrorCheck.status !== "PASS") {
    checks.push({ name: "auditAccount", status: "BLOCKED", detail: "Resolve testnet connectivity checks before account verification." });
  } else {
    try {
      const data = AccountResponse.parse(await readJson(`${TESTNET_MIRROR}/api/v1/accounts/${auditId}?transactions=false`));
      if (data.account !== auditId || data.deleted) throw new Error("Account mismatch or deleted");
      checks.push({
        name: "auditAccount", status: data.balance.balance > 0 ? "PASS" : "BLOCKED",
        detail: data.balance.balance > 0 ? "Audit account exists with a positive mirror-observed balance; key ownership and fee sufficiency are not verified." : "Audit account has zero mirror-observed balance; fund it with testnet HBAR before paid operations.",
        evidence: { accountId: data.account, balanceTinybars: String(data.balance.balance), balanceTimestamp: data.balance.timestamp },
      });
    } catch {
      checks.push({ name: "auditAccount", status: "FAIL", detail: "Account lookup failed or returned a missing, deleted, mismatched or invalid account/balance. Check the testnet account ID and mirror availability." });
    }
  }
  checks.push(env.HEDERA_PRIVATE_KEY?.trim()
    ? { name: "auditKeyPresence", status: "PASS", detail: "HEDERA_PRIVATE_KEY is present only; validity and account ownership have NOT been checked." }
    : { name: "auditKeyPresence", status: "BLOCKED", detail: "HEDERA_PRIVATE_KEY is missing. Configure it privately before the signer stage." });
  return report();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runHederaPreflight();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === "PASS" ? 0 : 1;
  } catch {
    console.error("Hedera preflight could not complete; no signing or transaction submission was attempted.");
    process.exitCode = 1;
  }
}
