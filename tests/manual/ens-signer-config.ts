import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

/** Local smoke preflight. Never include an input value in an error or log. */
export function liquiditySignerAddress(json: string): string {
  let parsed: unknown;
  try { parsed = JSON.parse(json); }
  catch { throw new Error("FAIL: ENS_AGENT_KEYS_JSON must be valid JSON containing a liquidity private key."); }
  const key = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) && "liquidity" in parsed
    ? parsed.liquidity : undefined;
  if (typeof key === "string" && /^0x[0-9a-fA-F]{40}$/.test(key)) {
    throw new Error("FAIL: ENS_AGENT_KEYS_JSON.liquidity contains a public address, not a private key. Use the dedicated agent account's matching private key locally.");
  }
  if (typeof key !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(key)) {
    throw new Error("FAIL: Liquidity signer must be a private key: 0x followed by 64 hexadecimal characters. Public keys and addresses cannot sign reports.");
  }
  try { return privateKeyToAccount(key as Hex).address; }
  catch { throw new Error("FAIL: Liquidity private key is not a valid secp256k1 signing key."); }
}
