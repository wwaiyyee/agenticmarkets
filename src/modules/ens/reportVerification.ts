import "server-only";

import { recoverTypedDataAddress, zeroAddress, zeroHash, type Hex } from "viem";
import { sepolia } from "viem/chains";

import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import { AgentIdentitySchema, PredictionSchema, SignedReportSchema } from "@/shared/schemas";
import type { AgentIdentity, Prediction, SignedReport } from "@/shared/types";

const reportDomain = { name: "AURA", version: "1", chainId: sepolia.id } as const;
const reportTypes = {
  AgentReport: [
    { name: "reportHash", type: "bytes32" },
    { name: "predictionHash", type: "bytes32" },
    { name: "hasPrediction", type: "bool" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

type ResolveHistoricalIdentity = (name: string, block: bigint) => Promise<AgentIdentity>;

export function reportTypedData(envelope: Pick<SignedReport, "reportHash" | "predictionHash" | "nonce">) {
  return {
    domain: reportDomain,
    types: reportTypes,
    primaryType: "AgentReport",
    message: {
      reportHash: `0x${envelope.reportHash}` as Hex,
      predictionHash: envelope.predictionHash === undefined ? zeroHash : `0x${envelope.predictionHash}` as Hex,
      hasPrediction: envelope.predictionHash !== undefined,
      nonce: BigInt(envelope.nonce),
    },
  } as const;
}

export function createReportVerifier(resolveHistoricalIdentity: ResolveHistoricalIdentity) {
  return async function verifySignature(value: SignedReport, identity: AgentIdentity, prediction?: Prediction) {
    try {
      const envelope = SignedReportSchema.parse(value);
      const snapshot = AgentIdentitySchema.parse(identity);
      const { report, reportHash, predictionHash, signature } = envelope;
      const identityJson = canonicalizeJson(snapshot);
      if (
        snapshot.provenance !== "LIVE" || snapshot.chainId !== sepolia.id ||
        snapshot.signingAddress === zeroAddress || report.provenance !== "LIVE" ||
        report.role !== snapshot.role || canonicalizeJson(report.identitySnapshot) !== identityJson ||
        canonicalizeJson(value.eip712Domain) !== canonicalizeJson(reportDomain) ||
        canonicalizeJson(value.report) !== canonicalizeJson(report) ||
        sha256Hex(canonicalizeJson(report)) !== reportHash ||
        (predictionHash !== undefined) !== (prediction !== undefined) ||
        !/^0x[0-9a-fA-F]{130}$/.test(signature)
      ) return false;

      if (prediction !== undefined) {
        const payload = PredictionSchema.parse(prediction);
        if (
          payload.provenance !== "LIVE" || payload.investigationId !== report.investigationId ||
          canonicalizeJson(payload.agent) !== identityJson ||
          canonicalizeJson(prediction) !== canonicalizeJson(payload) ||
          sha256Hex(canonicalizeJson(payload)) !== predictionHash
        ) return false;
      }

      const typedData = reportTypedData(envelope);
      if (typedData.message.nonce >= (1n << 256n)) return false;
      const signer = await recoverTypedDataAddress({ ...typedData, signature: signature as Hex });
      if (signer.toLowerCase() !== snapshot.signingAddress.toLowerCase()) return false;

      const historical = await resolveHistoricalIdentity(snapshot.ensName, BigInt(snapshot.resolvedAtBlock));
      return canonicalizeJson(historical) === identityJson;
    } catch {
      return false;
    }
  };
}
