import { expect, it } from "vitest";
import { ANALYSIS_PRICE_USD, PRICING_NOTE, SERVICE_FEE_COLLECTED, analysisPriceLabel } from "@/lib/service-fee";

it("prices the investigation, not the swap, and says nothing is collected on testnet", () => {
  expect(ANALYSIS_PRICE_USD).toBe("1.00");
  expect(analysisPriceLabel).toBe("$1.00");
  expect(SERVICE_FEE_COLLECTED).toBe(false);
  expect(PRICING_NOTE).toBe("not collected on testnet");
});
