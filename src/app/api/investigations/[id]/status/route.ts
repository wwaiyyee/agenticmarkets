/**
 * GET /api/investigations/[id]/status
 * 
 * Get investigation status and results
 * Returns current state, agent reports, and policy decision
 */

import { NextResponse } from "next/server";
import { createAuthHandlers } from "@/lib/auth";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { createInvestigationStore } from "@/lib/investigation-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const params = await context.params;
  try {
    // Check authentication
    const auth = createAuthHandlers();
    const session = await auth.getSessionFromRequest(request);
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    
    const investigationId = params.id;
    
    // Load investigation
    const collection = await getCollection(COLLECTIONS.investigations);
    const store = createInvestigationStore(collection);
    const record = await store.load(investigationId, session.address);
    
    if (!record) {
      return NextResponse.json({ error: "Investigation not found" }, { status: 404 });
    }
    
    // Return status and results
    return NextResponse.json({
      investigationId: record.investigationId,
      state: record.state,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      
      // Request details
      tokenSymbol: record.tokenSymbol,
      tokenAddress: record.tokenAddress,
      chainId: record.chainId,
      
      // Agent reports
      reports: {
        market: record.marketReport,
        security: record.securityReport,
        liquidity: record.liquidityReport,
        redteam: record.redteamReport,
        simulation: record.simulationReport,
        decision: record.decisionReport,
      },
      
      // Policy decision
      policy: record.policy,
      
      // Progress
      progressUpdates: record.progressUpdates ?? {},
      agentIdentities: record.agentIdentities ?? [],
      reportIdentities: record.reportIdentities ?? {},
      predictionCommitment: record.predictionCommitment ?? null,
      auditReceipt: record.auditReceipt ?? null,
      completedStages: record.completedStages,
      errors: record.errors,
      agentMessages: record.agentMessages ?? [],
      redTeamChallenges: record.redTeamChallenges ?? [],
      reportVersions: record.reportVersions ?? [],
      events: record.events ?? [],
      reinvestigationRound: record.reinvestigationRound ?? 0,
      usageMetrics: record.usageMetrics,
      finalReport: record.finalReport,
      graphTopology: record.graphTopology,
      
      // Approval status
      userApprovedAt: record.userApprovedAt,
      userRejectedAt: record.userRejectedAt,
      approvalNotes: record.approvalNotes,
    }, { headers: { "Cache-Control": "private, no-store", Vary: "Cookie" } });
    
  } catch (error) {
    console.error("Get investigation status error:", error);
    return NextResponse.json(
      { error: "Failed to load investigation status" },
      { status: 500 }
    );
  }
}
