import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { LiveGraphVisualizer } from "@/components/LiveGraphVisualizer";
import { runInvestigation } from "@/modules/ai/agents/investigation-graph";
import type { GraphTopology } from "@/lib/investigation-topology";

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
