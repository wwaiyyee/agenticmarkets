import { expect, it } from "vitest";
import { liquiditySignerAddress } from "../manual/ens-signer-config";

it("identifies a public address rather than emitting an opaque integration failure", () => {
  const address = "0x040a7d6ac64a122d4c21f339b997bf18826be58f";
  expect(() => liquiditySignerAddress(JSON.stringify({ liquidity: address }))).toThrow("contains a public address, not a private key");
  try { liquiditySignerAddress(JSON.stringify({ liquidity: address })); }
  catch (error) { expect(String(error)).not.toContain(address); }
});

it("validates key JSON, shape and scalar without exposing supplied secrets", () => {
  for (const json of ["invalid", "null", "[]", "{}", JSON.stringify({ liquidity: "1".repeat(64) }), JSON.stringify({ liquidity: `0x${"0".repeat(64)}` })]) {
    expect(() => liquiditySignerAddress(json)).toThrow(/^FAIL:/);
  }
  expect(liquiditySignerAddress(JSON.stringify({ liquidity: `0x${"1".repeat(64)}` })))
    .toBe("0x19E7E376E7C213B7E7e7e46cc70A5dD086DAff2A");
});
