import { continueApprovedInvestigation } from "./steps/approval";
export async function approvalWorkflow(investigationId: string): Promise<void> {
  "use workflow";
  await continueApprovedInvestigation(investigationId);
}
