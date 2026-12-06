import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { LiveGraphVisualizer } from "@/components/LiveGraphVisualizer";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import type { GraphTopology } from "@/lib/investigation-topology";

afterEach(cleanup);

it("renders actual LangGraph edges and persisted waiting proof instead of invented progress", async () => {
  let topology: GraphTopology | undefined;
  await runInvestigation("TEST", "0.0.123", 296, {
    now: () => Date.parse("2026-12-06T01:00:00Z"), maxReinvestigationRounds: 0,
    onTopology: async value => { topology = value; },
  });
  expect(topology?.edges).toContainEqual({ source: "merge_commit", target: "sign_reports", conditional: false });
  expect(topology?.edges).toContainEqual({ source: "sign_reports", target: "commit_prediction", conditional: false });
  expect(topology?.nodes).toContain("record_final_decision");
  expect(topology?.mermaid).toContain("human_review");
  render(<LiveGraphVisualizer investigationState="COMPLETED" completedStages={[]} reports={{}} events={[]} agentMessages={[]} redTeamChallenges={[]} reinvestigationRound={0} topology={topology}
    progress={{ commitment: { status: "WAITING", updatedAt: "2026-12-06T01:00:00Z", detail: "No verified HCS commitment." } }} />);
  expect(screen.getByRole("img", { name: "Actual LangGraph investigation topology" })).toBeTruthy();
  expect(screen.getByText("No verified HCS commitment.")).toBeTruthy();
  expect(screen.queryByText("active")).toBeNull();
});

it("shows an observed research retry as completed after the stored investigation completes", () => {
  render(<LiveGraphVisualizer investigationState="COMPLETED" completedStages={[]} reports={{}} events={[{ eventId: "retry-1", type: "REINVESTIGATION_STARTED", nodeId: "targeted_reinvestigation", summary: "Retry started", timestamp: "2026-12-06T01:00:00Z" }]} agentMessages={[]} redTeamChallenges={[]} reinvestigationRound={1} />);
  expect(within(screen.getByRole("group", { name: "Reinvestigation" })).getByText("completed")).toBeTruthy();
});
