import { expect, it } from "vitest";
import { SERVICE_FEE_BPS, SERVICE_FEE_COLLECTED, serviceFeeLabel, serviceFeeRaw } from "@/lib/service-fee";

it("is a published 0.3% success fee that is not collected on testnet", () => {
  expect(SERVICE_FEE_BPS).toBe(30);
  expect(serviceFeeLabel).toBe("0.3%");
  expect(SERVICE_FEE_COLLECTED).toBe(false);
});

it("computes the fee in exact raw units, rounding down, and rejects non-amounts", () => {
  expect(serviceFeeRaw("100000000")).toBe("300000"); // 1 HBAR → 0.003 HBAR
  expect(serviceFeeRaw("1000000000000000000")).toBe("3000000000000000"); // 1 ETH → 0.003 ETH
  expect(serviceFeeRaw("333")).toBe("0");
  for (const bad of [undefined, "", "0", "-1", "1.5", "abc"]) expect(serviceFeeRaw(bad)).toBeUndefined();
});
