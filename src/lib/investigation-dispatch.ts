import "server-only";
import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";
import { investigationWorkflow } from "@/workflows/investigation";

export async function dispatchInvestigation(id: string): Promise<void> {
  try {
    await start(investigationWorkflow, [id], { hook: { token: `investigation:${id}`, minRetention: "30 days" } });
  } catch (error) {
    if (!HookConflictError.is(error)) throw error;
  }
}
