import { NextResponse } from "next/server";
import { createAuthHandlers } from "@/lib/auth";
import { loadServerConfig } from "@/lib/config";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { createInvestigationStore } from "@/lib/investigation-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Legacy token investigations have no server-bound amount/quote/intent. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const respond = (body: unknown, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
  try {
    const origin = loadServerConfig().APP_ORIGIN;
    if (!origin || request.headers.get("origin") !== origin) return respond({ error: "Origin mismatch" }, 403);
    const session = await createAuthHandlers().getSessionFromRequest(request);
    if (!session) return respond({ error: "Authentication required" }, 401);
    const { id } = await context.params;
    const store = createInvestigationStore(await getCollection(COLLECTIONS.investigations));
    const record = await store.load(id, session.address);
    if (!record) return respond({ error: "Investigation not found" }, 404);
    return respond({ executionEligible: false, error: "A token investigation or review acknowledgment cannot authorize a swap. Use an exact trade request and the verified intent/proof guard workflow.", blockers: record.policy?.executionBlockers ?? ["No verified policy decision"] }, 409);
  } catch {
    return respond({ executionEligible: false, error: "Execution prerequisites unavailable" }, 503);
  }
}
