import canonicalize from "canonicalize";
import { sha256, stringToBytes } from "viem";

export const PREDICTION_COMMITMENT_DOMAIN = "AURA_PREDICTION_V1" as const;

function assertHashableJson(value: unknown, path = "$"): void {
  if (value === undefined) {
    throw new Error(`Canonical JSON cannot contain undefined at ${path}`);
  }
  if (typeof value === "bigint") {
    throw new Error(`Canonical JSON cannot contain BigInt at ${path}`);
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    throw new Error(`Canonical JSON cannot contain non-finite number at ${path}`);
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertHashableJson(item, `${path}[${index}]`));
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      assertHashableJson(entry, `${path}.${key}`);
    }
  }
}

/**
 * Serializes a JSON value using RFC 8785 canonicalization while rejecting
 * undefined values, BigInt instances, and non-finite numbers.
 */
export function canonicalizeJson(value: unknown): string {
  assertHashableJson(value);
  const serialized = canonicalize(value);
  if (typeof serialized !== "string") {
    throw new Error("Value could not be canonically serialized");
  }
  return serialized;
}

/**
 * Computes a lowercase 64-hex SHA-256 digest over UTF-8 text.
 */
export function sha256Hex(value: string): string {
  return sha256(stringToBytes(value)).slice(2).toLowerCase();
}

/**
 * Computes the canonical SHA-256 commitment hash for a signed prediction and 32-byte hex salt.
 */
export function computePredictionCommitmentHash(signedPrediction: unknown, salt: string): string {
  if (!/^[a-f0-9]{64}$/.test(salt)) {
    throw new Error("Commitment salt must be 32 lowercase hex bytes");
  }
  const canonical = canonicalizeJson({
    domain: PREDICTION_COMMITMENT_DOMAIN,
    signedPrediction,
    salt,
  });
  return sha256Hex(canonical);
}
