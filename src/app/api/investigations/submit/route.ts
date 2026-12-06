/**
 * POST /api/investigations/submit
 * 
 * Submit a new investigation request
 * Creates record and starts agent execution
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { createAuthHandlers } from "@/lib/auth";
import { loadServerConfig } from "@/lib/config";
import { mongoRateLimiter } from "@/lib/rate-limit";
import { createAndRunInvestigation } from "@/lib/run-investigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SubmitRequestSchema = z.object({
  tokenSymbol: z.string().min(1).max(20),
  tokenAddress: z.string().min(1).max(100),
  chainId: z.union([z.literal(11155111), z.literal(296)]),
});

export async function POST(request: Request) {
  try {
    const config = loadServerConfig();
    
    // Check origin
    if (!config.APP_ORIGIN || request.headers.get("origin") !== config.APP_ORIGIN) {
      return NextResponse.json({ error: "Origin mismatch" }, { status: 403 });
    }
    
    // Check authentication
    const auth = createAuthHandlers();
    const session = await auth.getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    
    // Parse request
    const body = await request.json();
    const parsed = SubmitRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request", details: parsed.error.format() }, { status: 400 });
    }
    
    // Rate limiting
    const rateLimitResult = await mongoRateLimiter.consume(
      `investigation:${session.address.toLowerCase()}`,
      3, // Max 3 investigations
      300_000, // Per 5 minutes
      new Date()
    );
    
    if (!rateLimitResult.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded. Try again in a few minutes." }, { status: 429 });
    }
    
    // Create and start investigation
    const investigationId = await createAndRunInvestigation({
      userAddress: session.address,
      tokenSymbol: parsed.data.tokenSymbol,
      tokenAddress: parsed.data.tokenAddress,
      chainId: parsed.data.chainId,
    });
    
    return NextResponse.json({
      investigationId,
      status: "CREATED",
      message: "Investigation started. Agents are analyzing your request.",
    }, { status: 202 });
    
  } catch (error) {
    console.error("Submit investigation error:", error);
    return NextResponse.json(
      { error: "Failed to start investigation" },
      { status: 500 }
    );
  }
}
