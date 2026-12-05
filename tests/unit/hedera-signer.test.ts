import { describe, expect, it, vi } from "vitest";
import { inspectSignerBinding, verifyHederaSigner } from "../../scripts/hedera/verify-signer.mjs";

// Public secp256k1 generator vector (private scalar 1), test-only.
const key = "0".repeat(63) + "1";
const publicKey = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798";
const address = "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf";
const id = "0.0.123";
const account = { account: id, deleted: false, evm_address: address, key: { _type: "ECDSA_SECP256K1", key: publicKey } };

describe("read-only ECDSA account binding", () => {
  it("matches the current account key, including after an alias/key rotation", () => {
    expect(inspectSignerBinding(key, id, account).binding).toBe("CURRENT_KEY_MATCH");
    expect(inspectSignerBinding(`0x${key}`, id, { ...account, evm_address: "0x" + "2".repeat(40) }).status).toBe("PASS");
  });
  it("reports a hollow alias match as pending completion, never a native key confirmation", () => {
    expect(inspectSignerBinding(key, id, { ...account, key: null })).toMatchObject({ status: "BLOCKED", binding: "HOLLOW_ALIAS_MATCH", needsAccountCompletion: true });
    expect(inspectSignerBinding("2".repeat(64), id, { ...account, key: null }).binding).toBe("MISMATCH");
  });
  it("rejects old keys even if the immutable EVM alias still matches", () => {
    expect(inspectSignerBinding(key, id, { ...account, key: { ...account.key, key: "03" + "1".repeat(64) } }).binding).toBe("MISMATCH");
  });
  it.each(["ED25519", "ProtobufEncoded"])("blocks unsupported key type %s", type => {
    expect(inspectSignerBinding(key, id, { ...account, key: { _type: type, key: publicKey } }).binding).toBe("UNSUPPORTED_KEY");
  });
  it.each([
    { ...account, deleted: true },
    { ...account, account: "0.0.456" },
    { ...account, key: undefined },
    { ...account, key: { ...account.key, key: "bad" } },
    { ...account, key: null, evm_address: undefined },
  ])("rejects malformed/missing account evidence", payload => {
    expect(inspectSignerBinding(key, id, payload).status).toBe("FAIL");
  });
  it.each(["bad-secret", "0".repeat(64), "f".repeat(64)])("sanitizes invalid key errors", invalid => {
    const result = inspectSignerBinding(invalid, id, account);
    expect(result.status).toBe("FAIL");
    expect(JSON.stringify(result)).not.toContain(invalid);
  });
  it("does not fetch or derive a signer after unsafe configuration", async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const result = await verifyHederaSigner({ HEDERA_NETWORK: "mainnet", HEDERA_PRIVATE_KEY: key }, fetchFn);
    expect(result.binding).toBe("NOT_CHECKED");
    expect(fetchFn).not.toHaveBeenCalled();
  });
  it("reads current key state over fixed testnet endpoints without transmitting secrets", async () => {
    const fetchFn = vi.fn<typeof fetch>(async input => {
      if (String(input).includes("hashio")) return Response.json({ jsonrpc: "2.0", id: 1, result: "0x128" });
      if (String(input).endsWith("/supply")) return Response.json({ released_supply: "100", total_supply: "200", timestamp: "1.000000001" });
      return Response.json({ ...account, balance: { balance: 1, timestamp: "1.000000001" } });
    });
    const result = await verifyHederaSigner({ HEDERA_ACCOUNT_ID: id, HEDERA_PRIVATE_KEY: key }, fetchFn);
    expect(result.status).toBe("PASS");
    expect(result.signingPerformed).toBe(false);
    expect(result.executionAuthorized).toBe(false);
    expect(JSON.stringify({ result, calls: fetchFn.mock.calls })).not.toContain(key);
    expect(fetchFn).toHaveBeenCalledTimes(4);
  });
});
