/**
 * POST /api/investigations/[id]/reject
 *
 * User rejects the investigation / proposed trade.
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { loadServerConfig } from "@/lib/config";
import { mongoRateLimiter } from "@/lib/rate-limit";
import { createAuthHandlers } from "@/lib/auth";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { createInvestigationStore } from "@/lib/investigation-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RejectRequestSchema = z.object({
  notes: z.string().max(500).optional(),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    const origin = loadServerConfig().APP_ORIGIN;
    if (!origin || request.headers.get("origin") !== origin) return NextResponse.json({ error: "Origin mismatch" }, { status: 403 });
    const auth = createAuthHandlers();
    const session = await auth.getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const investigationId = params.id;
    if (!(await mongoRateLimiter.consume(`investigation-review:${session.address.toLowerCase()}`, 5, 60000, new Date())).allowed) return NextResponse.json({ error: "Review rate limit reached" }, { status: 429 });
    const text = await request.text();
    if (text.length > 2048) return NextResponse.json({ error: "Request too large" }, { status: 413 });
    let body: unknown;
    try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
    const parsed = RejectRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const collection = await getCollection(COLLECTIONS.investigations);
    const store = createInvestigationStore(collection);
    const record = await store.load(investigationId, session.address);

    if (!record) {
      return NextResponse.json({ error: "Investigation not found" }, { status: 404 });
    }

    if (record.state !== "COMPLETED") {
      return NextResponse.json({ error: "Investigation is not completed yet" }, { status: 400 });
    }

    await store.reject(investigationId, session.address, parsed.data.notes);

    return NextResponse.json({
      investigationId,
      rejected: true,
      message: "Trade rejected by user. No swap will be executed.",
    });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { error: errorMsg.includes("already") ? errorMsg : "Failed to reject investigation" },
      { status: errorMsg.includes("already") ? 409 : 500 }
    );
  }
}
