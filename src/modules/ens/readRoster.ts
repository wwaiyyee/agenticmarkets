import "server-only";

import { loadServerConfig, type ServerConfig } from "@/lib/config";
import { AgentRoleSchema } from "@/shared/schemas";
import type { AgentIdentity } from "@/shared/types";
import { createEnsIdentityResolver } from "./resolveAgent";

export async function readEnsRoster(
  readConfig: () => Pick<ServerConfig, "ENS_PARENT_NAME" | "SEPOLIA_RPC_URL"> = loadServerConfig,
  createResolver = createEnsIdentityResolver,
): Promise<AgentIdentity[]> {
  try {
    const { ENS_PARENT_NAME: parent, SEPOLIA_RPC_URL: rpcUrl } = readConfig();
    if (!parent || !rpcUrl) return [];

    const resolveIdentity = createResolver(parent, rpcUrl);
    const results = await Promise.allSettled(
      AgentRoleSchema.options.map(role => resolveIdentity(`${role}.${parent}`)),
    );
    return results.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
  } catch {
    return [];
  }
}
