import "server-only";

import { randomBytes } from "node:crypto";
import { type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { z } from "zod";

import { ServiceUnavailableError } from "@/lib/errors";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { ENSService } from "@/shared/interfaces";
import {
  AgentIdentitySchema,
  AgentReportSchema,
  AgentRoleSchema,
  NonNegativeIntegerStringSchema,
} from "@/shared/schemas";
import type { AgentIdentity } from "@/shared/types";
import { createReportVerifier, reportTypedData } from "./reportVerification";
import { createEnsIdentityResolver } from "./resolveAgent";

type ResolveIdentity = ReturnType<typeof createEnsIdentityResolver>;
const AgentKeysSchema = z.partialRecord(AgentRoleSchema, z.string().regex(/^0x[0-9a-fA-F]{64}$/));

function configuredAccounts(json: string | undefined) {
  const accounts = new Map<string, ReturnType<typeof privateKeyToAccount>>();
  if (!json) return accounts;

  try {
    const keys = AgentKeysSchema.parse(JSON.parse(json));
    for (const [role, key] of Object.entries(keys)) {
      if (key) accounts.set(role, privateKeyToAccount(key as Hex));
    }
    const addresses = new Set([...accounts.values()].map(account => account.address.toLowerCase()));
    if (addresses.size !== accounts.size) throw new Error("Duplicate agent keys");
    return accounts;
  } catch {
    throw new ServiceUnavailableError("ENS agent signer configuration is invalid.");
  }
}

function identityRecords(identity: AgentIdentity) {
  return {
    ensName: identity.ensName,
    role: identity.role,
    signingAddress: identity.signingAddress,
    resolverAddress: identity.resolverAddress,
    capabilities: identity.capabilities,
    version: identity.version,
    chainId: identity.chainId,
    provenance: identity.provenance,
  };
}

export function createEnsService(
  config: { parentName: string; rpcUrl: string; agentKeysJson?: string },
  readIdentity: ResolveIdentity = createEnsIdentityResolver(config.parentName, config.rpcUrl),
): ENSService {
  const parent = normalize(config.parentName.trim());
  const accounts = configuredAccounts(config.agentKeysJson);

  async function readLiveIdentity(name: string, block?: bigint): Promise<AgentIdentity> {
    const normalized = normalize(name.trim());
    const role = AgentRoleSchema.parse(normalized.split(".")[0]);
    if (normalized !== `${role}.${parent}`) throw new Error("ENS name is outside the configured agent roster");

    let identity: AgentIdentity;
    try {
      identity = AgentIdentitySchema.parse(await readIdentity(normalized, block));
    } catch {
      throw new ServiceUnavailableError("Sepolia ENS identity could not be read.");
    }
    if (
      identity.provenance !== "LIVE" || identity.chainId !== sepolia.id ||
      identity.ensName !== normalized || identity.role !== role ||
      (block !== undefined && BigInt(identity.resolvedAtBlock) !== block)
    ) throw new Error("ENS identity does not match the requested snapshot");
    return identity;
  }

  return {
    resolveAgent: name => readLiveIdentity(name),
    async resolveAgentAt(name, block) {
      return readLiveIdentity(name, BigInt(NonNegativeIntegerStringSchema.parse(block)));
    },
    async discoverAgents() {
      const resolutions = await Promise.allSettled(AgentRoleSchema.options.map(role =>
        readLiveIdentity(`${role}.${parent}`),
      ));
      const identities = resolutions.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
      const signingAddresses = identities.map(identity => identity.signingAddress.toLowerCase());
      const isolatedIdentities = identities.filter((_, index) =>
        signingAddresses.indexOf(signingAddresses[index]) === signingAddresses.lastIndexOf(signingAddresses[index]),
      );
      if (isolatedIdentities.length === 0) throw new ServiceUnavailableError("Live ENS roster is unavailable.");
      return isolatedIdentities;
    },
    async signReport(value) {
      const report = AgentReportSchema.parse(value);
      const snapshot = report.identitySnapshot;
      if (
        report.provenance !== "LIVE" || snapshot.provenance !== "LIVE" ||
        report.role !== snapshot.role || snapshot.chainId !== sepolia.id ||
        canonicalizeJson(value) !== canonicalizeJson(report)
      ) throw new Error("Report must match its live Sepolia identity snapshot.");

      const account = accounts.get(report.role);
      if (!account || account.address.toLowerCase() !== snapshot.signingAddress.toLowerCase()) {
        throw new ServiceUnavailableError("ENS agent signing key does not match its identity.");
      }

      const [historical, current] = await Promise.all([
        readLiveIdentity(snapshot.ensName, BigInt(snapshot.resolvedAtBlock)),
        readLiveIdentity(snapshot.ensName),
      ]);
      if (
        canonicalizeJson(historical) !== canonicalizeJson(snapshot) ||
        BigInt(current.resolvedAtBlock) < BigInt(snapshot.resolvedAtBlock) ||
        canonicalizeJson(identityRecords(current)) !== canonicalizeJson(identityRecords(snapshot))
      ) throw new Error("Report identity is no longer verified on Sepolia.");

      const reportHash = sha256Hex(canonicalizeJson(report));
      const nonce = BigInt(`0x${randomBytes(32).toString("hex")}`).toString();
      const typedData = reportTypedData({ reportHash, nonce });
      const signature = await account.signTypedData(typedData);
      return { report, reportHash, nonce, eip712Domain: typedData.domain, signature };
    },
    verifySignature: createReportVerifier(readLiveIdentity),
  };
}
