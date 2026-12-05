import type { InvestigationState } from "./types";
import { unavailable } from "./report";

export async function simulationAgentNode(state: InvestigationState): Promise<Partial<InvestigationState>> {
  return { simulationReport: unavailable("simulation", "Trade-specific stress inputs unavailable. No default trade size, price, gas or scenario likelihood is substituted.", state) };
}
