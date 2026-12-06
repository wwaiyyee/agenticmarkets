import { performInvestigation } from "./steps/investigation";

/** Only an opaque reference enters Workflow's durable argument log. */
export async function investigationWorkflow(id: string): Promise<void> {
  "use workflow";
  await performInvestigation(id);
}
