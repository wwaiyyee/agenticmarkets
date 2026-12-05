import { createECDH } from "node:crypto";
import { pathToFileURL } from "node:url";
import { keccak256 } from "viem";
import { z } from "zod";
import { runHederaPreflight, TESTNET_MIRROR } from "./preflight.mjs";

const Account = z.object({
  account: z.string().regex(/^0\.0\.[1-9]\d{0,18}$/),
  deleted: z.literal(false),
  evm_address: z.string().regex(/^0x[\da-fA-F]{40}$/).nullable(),
  key: z.object({ _type: z.string(), key: z.string() }).nullable(),
});

/**
 * Compare a raw ECDSA private key to a mirror-observed current key or hollow alias.
 * No signing. A rotated account's original EVM alias is never a substitute for its current key.
 * @param {string} privateKey
 * @param {string} accountId
 * @param {unknown} payload
 */
export function inspectSignerBinding(privateKey, accountId, payload) {
  try {
    const raw = privateKey.trim().replace(/^0x/, "");
    if (!/^[a-fA-F0-9]{64}$/.test(raw)) throw new Error();
    const pair = createECDH("secp256k1");
    pair.setPrivateKey(Buffer.from(raw, "hex"));
    const account = Account.parse(payload);
    if (account.account !== accountId) throw new Error();
    if (account.key === null) {
      const publicBytes = /** @type {`0x${string}`} */ (`0x${pair.getPublicKey("hex", "uncompressed").slice(2)}`);
      const derivedAddress = `0x${keccak256(publicBytes).slice(-40)}`;
      return account.evm_address?.toLowerCase() === derivedAddress
        ? { status: "BLOCKED", binding: "HOLLOW_ALIAS_MATCH", needsAccountCompletion: true, detail: "The key matches the hollow account's EVM alias. No native key is recorded yet; completion requires a separately authorized signed transaction." }
        : { status: "FAIL", binding: "MISMATCH", needsAccountCompletion: false, detail: "Configured key does not match the hollow account alias." };
    }
    if (account.key._type !== "ECDSA_SECP256K1") {
      return { status: "BLOCKED", binding: "UNSUPPORTED_KEY", needsAccountCompletion: false, detail: "This check supports a single ECDSA key only; ED25519 and composite keys require separate handling." };
    }
    if (!/^(02|03)[a-fA-F0-9]{64}$/.test(account.key.key)) throw new Error();
    return pair.getPublicKey("hex", "compressed") === account.key.key.toLowerCase()
      ? { status: "PASS", binding: "CURRENT_KEY_MATCH", needsAccountCompletion: false, detail: "Local ECDSA key matches the mirror-observed current account key. No transaction or topic permission has been verified." }
      : { status: "FAIL", binding: "MISMATCH", needsAccountCompletion: false, detail: "Configured key does not match the current account key. An EVM alias match cannot override a rotated key." };
  } catch {
    // Never expose parser, provider, or cryptographic exception text.
    return { status: "FAIL", binding: "UNAVAILABLE", needsAccountCompletion: false, detail: "Invalid key format, account mismatch or malformed account response. No signing attempted." };
  }
}

/** @param {Record<string, string | undefined>} env @param {typeof globalThis.fetch} fetchFn */
export async function verifyHederaSigner(env = process.env, fetchFn = globalThis.fetch) {
  const preflight = await runHederaPreflight(env, fetchFn);
  const base = { scope: "READ_ONLY_HEDERA_SIGNER_CHECK", network: "hedera-testnet", checkedAt: new Date().toISOString(), signingPerformed: false, executionAuthorized: false, preflight };
  if (preflight.status !== "PASS") return { ...base, status: "BLOCKED", binding: "NOT_CHECKED" };
  const accountId = env.HEDERA_ACCOUNT_ID?.trim() ?? "";
  try {
    const response = await fetchFn(`${TESTNET_MIRROR}/api/v1/accounts/${accountId}?transactions=false`, {
      redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error();
    return { ...base, accountId, ...inspectSignerBinding(env.HEDERA_PRIVATE_KEY ?? "", accountId, await response.json()) };
  } catch {
    return { ...base, accountId, status: "FAIL", binding: "UNAVAILABLE", detail: "Mirror account-key lookup failed; no signing attempted." };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await verifyHederaSigner();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.status === "PASS" ? 0 : 1;
  } catch {
    console.error("Signer check unavailable; no signing attempted.");
    process.exitCode = 1;
  }
}
