import "server-only";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { approvalWorkflow } from "@/workflows/approval";
export async function dispatchApproval(id: string): Promise<void> {
  try { await start(approvalWorkflow, [id], { hook: { token: `investigation-approval:${id}`, minRetention: "30 days" } }); }
  catch (error) { if (!HookConflictError.is(error)) throw error; }
}
