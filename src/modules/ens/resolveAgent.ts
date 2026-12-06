import "server-only";

import { createPublicClient, http, zeroAddress } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { z } from "zod";

import { AgentIdentitySchema, AgentRoleSchema } from "@/shared/schemas";

function createSepoliaClient(rpcUrl: string) {
  return createPublicClient({ chain: sepolia, transport: http(rpcUrl), ccipRead: false });
}

type IdentityReader = Pick<ReturnType<typeof createSepoliaClient>,
  "getChainId" | "getBlock" | "getEnsAddress" | "getEnsResolver" | "getEnsText">;

const CapabilitiesSchema = z.array(z.string().trim().min(1)).min(1);

export function createEnsIdentityResolver(
  parentName: string,
  rpcUrl: string,
  client: IdentityReader = createSepoliaClient(rpcUrl),
) {
  const parent = normalize(parentName.trim());
  if (!parent.endsWith(".eth")) throw new Error("ENS parent must be an .eth name");

  return async function resolveAgentIdentity(inputName: string, atBlock?: bigint) {
    const name = normalize(inputName.trim());
    const role = AgentRoleSchema.parse(name.split(".")[0]);
    if (name !== `${role}.${parent}`) throw new Error("ENS name is outside the configured agent roster");
    if (await client.getChainId() !== sepolia.id) throw new Error("ENS endpoint must use Ethereum Sepolia");

    const block = await client.getBlock(atBlock === undefined
      ? { blockTag: "finalized" }
      : { blockNumber: atBlock });
    if (block.number === null || block.hash === null ||
        (atBlock !== undefined && block.number !== atBlock)) {
      throw new Error("ENS resolution block is unavailable");
    }
    const query = { name, blockNumber: block.number };
    const [signingAddress, resolverAddress, recordedRole, capabilityRecord, version] = await Promise.all([
      client.getEnsAddress({ ...query, strict: true }),
      client.getEnsResolver(query),
      client.getEnsText({ ...query, strict: true, key: "aura.role" }),
      client.getEnsText({ ...query, strict: true, key: "aura.capabilities" }),
      client.getEnsText({ ...query, strict: true, key: "aura.version" }),
    ]);
    if (!signingAddress || signingAddress === zeroAddress || resolverAddress === zeroAddress ||
        recordedRole !== role || !capabilityRecord || !version?.trim()) {
      throw new Error("ENS agent identity records are missing or invalid");
    }

    const capabilities = CapabilitiesSchema.parse(JSON.parse(capabilityRecord));
    const canonicalBlock = await client.getBlock({ blockNumber: block.number });
    if (canonicalBlock.number !== block.number || canonicalBlock.hash !== block.hash) {
      throw new Error("ENS resolution block is no longer canonical");
    }

    return AgentIdentitySchema.parse({
      ensName: name,
      role,
      capabilities,
      version,
      signingAddress,
      resolverAddress,
      chainId: sepolia.id,
      resolvedAtBlock: block.number.toString(),
      blockHash: block.hash,
      provenance: "LIVE",
    });
  };
}
