/**
 * POST /api/investigations/[id]/approve
 * 
 * User approves the investigation and policy decision
 * This is required before execution can proceed
 */

import { NextResponse } from "next/server";
import { z } from "zod";
import { createAuthHandlers } from "@/lib/auth";
import { COLLECTIONS, getCollection } from "@/lib/mongodb";
import { createInvestigationStore } from "@/lib/investigation-store";
import { createServiceRegistry } from "@/lib/services";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ApproveRequestSchema = z.object({
  notes: z.string().max(500).optional(),
  consentToAudit: z.boolean(),
  consentToExecution: z.boolean(),
});

export async function POST(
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
    
    // Parse request
    const body = await request.json();
    const parsed = ApproveRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request", details: parsed.error.format() }, { status: 400 });
    }
    
    // Load investigation to verify it's ready for approval
    const collection = await getCollection(COLLECTIONS.investigations);
    const store = createInvestigationStore(collection);
    const record = await store.load(investigationId, session.address);
    
    if (!record) {
      return NextResponse.json({ error: "Investigation not found" }, { status: 404 });
    }
    
    if (record.state !== "COMPLETED") {
      return NextResponse.json({ error: "Investigation is not completed yet" }, { status: 400 });
    }
    
    if (!record.policy) {
      return NextResponse.json({ error: "No policy decision available" }, { status: 400 });
    }
    
    if (record.policy.decision === "REJECT") {
      return NextResponse.json({ error: "Cannot approve a rejected investigation" }, { status: 400 });
    }
    
    // Check required consents
    if (!parsed.data.consentToAudit) {
      return NextResponse.json({ error: "Must consent to HCS audit recording" }, { status: 400 });
    }
    
    // Approve investigation
    await store.approve(investigationId, session.address, parsed.data.notes);
    
    // Record decision to HCS audit trail (if configured)
    // Note: This requires the policy decision to be in shared schema format with
    // investigationId, reportHash, provenance, etc. Currently the AI module returns
    // a different PolicyDecision shape, so this will fail until we add transformation.
    let auditReceipt = null;
    let auditError = null;
    try {
      const services = createServiceRegistry();
      // This will throw ServiceUnavailableError if HCS not configured (expected in dev)
      // or if policy format doesn't match shared schema (needs transformation)
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      auditReceipt = await services.web3.recordDecision(record.policy as any);
    } catch (error) {
      auditError = error instanceof Error ? error.message : String(error);
      console.warn("HCS recordDecision skipped:", auditError);
      // Continue - approval is logged locally, HCS recording is optional for MVP
    }
    
    // If execution consent given and policy is REVIEW (not REJECT), can proceed to guards
    // (This would integrate with WEB-05 execution guards)
    const canExecute = parsed.data.consentToExecution && record.policy.decision === "REVIEW";
    
    return NextResponse.json({
      investigationId,
      approved: true,
      canExecute,
      auditReceipt: auditReceipt ? {
        topicId: auditReceipt.topicId,
        sequenceNumber: auditReceipt.sequenceNumber,
        state: auditReceipt.state,
      } : null,
      auditError,
      message: canExecute 
        ? "Investigation approved. REVIEW policy allows execution with guards validation."
        : "Investigation approved. Execution blocked by REJECT policy or no consent.",
    });
    
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    console.error("Approve investigation error:", error);
    return NextResponse.json(
      { error: errorMsg.includes("already approved") ? errorMsg : "Failed to approve investigation" },
      { status: error instanceof Error && errorMsg.includes("already approved") ? 409 : 500 }
    );
  }
}
