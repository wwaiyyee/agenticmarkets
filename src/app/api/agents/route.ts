import { NextResponse } from "next/server";
import { sepolia } from "viem/chains";
import { z } from "zod";

import { readEnsRoster } from "@/modules/ens/readRoster";
import { AgentIdentitySchema, AgentRoleSchema, LiveProvenanceSchema } from "@/shared/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PublicAgentIdentitySchema = AgentIdentitySchema.extend({ chainId: z.literal(sepolia.id), provenance: LiveProvenanceSchema });

export async function GET() {
  const identities = await readEnsRoster();
  const byRole = new Map(identities.map(identity => [identity.role, identity]));
  const agents = AgentRoleSchema.options.map(role => {
    const identity = PublicAgentIdentitySchema.safeParse(byRole.get(role));
    return identity.success
      ? { role, status: "RESOLVED", identity: identity.data }
      : { role, status: "UNAVAILABLE", identity: null };
  });
  const resolved = agents.filter(agent => agent.status === "RESOLVED").length;
  let status = "PARTIAL";
  if (resolved === 0) status = "UNAVAILABLE";
  if (resolved === agents.length) status = "RESOLVED";

  return NextResponse.json({ status, agents }, {
    status: resolved === 0 ? 503 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
