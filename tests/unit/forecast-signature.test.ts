import { expect, it } from "vitest";
import { privateKeyToAccount } from "viem/accounts";
import { signForecast, verifyOriginalForecast } from "@/modules/ai/forecast-signature";
import { fixturePrediction, fixtureAgentReport } from "../fixtures/contracts";
const key = `0x${"1".repeat(64)}` as const;
const identity = { ...fixturePrediction.agent, signingAddress: privateKeyToAccount(key).address, provenance: "LIVE" as const };
const prediction = { ...fixturePrediction, agent: identity, provenance: "LIVE" as const };
const report = { ...fixtureAgentReport, identitySnapshot: identity, provenance: "LIVE" as const };
it("binds the original report, forecast, nonce, domain and historical ENS block", async () => {
  const signed = await signForecast(prediction, report, key);
  const ens = { resolveAgentAt: async () => identity };
  expect(await verifyOriginalForecast(signed, report, ens)).toBe(true);
  expect(await verifyOriginalForecast({ ...signed, nonce: "1" }, report, ens)).toBe(false);
  expect(await verifyOriginalForecast(signed, { ...report, summary: "modified" }, ens)).toBe(false);
  expect(await verifyOriginalForecast({ ...signed, prediction: { ...prediction, pBps: 1 } }, report, ens)).toBe(false);
  expect(await verifyOriginalForecast(signed, report, { resolveAgentAt: async () => ({ ...identity, blockHash: `0x${"f".repeat(64)}` }) })).toBe(false);
  expect(await verifyOriginalForecast(signed, report, { resolveAgentAt: async () => { throw new Error("history unavailable"); } })).toBe(false);
});
