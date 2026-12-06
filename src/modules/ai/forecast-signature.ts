import "server-only";
import { randomBytes } from "node:crypto";
import { recoverTypedDataAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { AgentReportSchema, PredictionSchema, SignedPredictionSchema } from "@/shared/schemas";
import type { AgentReport, Prediction, SignedPrediction } from "@/shared/types";
import type { ENSService } from "@/shared/interfaces";

const domain = { name: "AURA", version: "1", chainId: 11155111 } as const;
const types = { AgentReport: [{ name: "reportHash", type: "bytes32" }, { name: "predictionHash", type: "bytes32" }, { name: "hasPrediction", type: "bool" }, { name: "nonce", type: "uint256" }] } as const;
function typedData(signed: Pick<SignedPrediction, "reportDigest" | "predictionHash" | "nonce">) {
  return { domain, types, primaryType: "AgentReport", message: { reportHash: `0x${signed.reportDigest}` as Hex, predictionHash: `0x${signed.predictionHash}` as Hex, hasPrediction: true, nonce: BigInt(signed.nonce) } } as const;
}

/** P1 forecast envelope uses the existing AURA v1 forecast-bearing report signature domain. */
export async function signForecast(predictionValue: Prediction, reportValue: AgentReport, key: string): Promise<SignedPrediction> {
  const prediction = PredictionSchema.parse(predictionValue), report = AgentReportSchema.parse(reportValue);
  if (prediction.provenance !== "LIVE" || report.provenance !== "LIVE" || prediction.investigationId !== report.investigationId || canonicalizeJson(prediction.agent) !== canonicalizeJson(report.identitySnapshot)) throw new Error("Forecast report binding invalid");
  const account = privateKeyToAccount(key as Hex);
  if (account.address.toLowerCase() !== prediction.agent.signingAddress.toLowerCase()) throw new Error("Forecast key does not match ENS identity");
  const envelope = { prediction, reportDigest: sha256Hex(canonicalizeJson(report)), predictionHash: sha256Hex(canonicalizeJson(prediction)), nonce: BigInt(`0x${randomBytes(32).toString("hex")}`).toString(), eip712Domain: domain };
  return SignedPredictionSchema.parse({ ...envelope, signature: await account.signTypedData(typedData(envelope)) });
}

export async function verifyOriginalForecast(value: SignedPrediction, original: AgentReport, ens: Pick<ENSService, "resolveAgentAt">): Promise<boolean> {
  try {
    const signed = SignedPredictionSchema.parse(value), report = AgentReportSchema.parse(original), prediction = signed.prediction;
    if (prediction.provenance !== "LIVE" || prediction.agent.provenance !== "LIVE" || report.provenance !== "LIVE" ||
        canonicalizeJson(signed.eip712Domain) !== canonicalizeJson(domain) || signed.reportDigest !== sha256Hex(canonicalizeJson(report)) ||
        signed.predictionHash !== sha256Hex(canonicalizeJson(prediction)) || prediction.investigationId !== report.investigationId || report.role !== prediction.agent.role ||
        canonicalizeJson(prediction.agent) !== canonicalizeJson(report.identitySnapshot) || BigInt(signed.nonce) >= 1n << 256n) return false;
    const signer = await recoverTypedDataAddress({ ...typedData(signed), signature: signed.signature as Hex });
    if (signer.toLowerCase() !== prediction.agent.signingAddress.toLowerCase()) return false;
    const historical = await ens.resolveAgentAt(prediction.agent.ensName, prediction.agent.resolvedAtBlock);
    return canonicalizeJson(historical) === canonicalizeJson(prediction.agent);
  } catch { return false; }
}
