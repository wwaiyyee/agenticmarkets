import type { IconName } from "@/components/Icon";

// Product role definitions only. Live identities and findings must come from ENS and the investigation service.
export const agentRoles: { id: string; name: string; focus: string; icon: IconName }[] = [
  { id: "market", name: "Market", focus: "Price context, volatility and a measurable forecast.", icon: "chart" },
  { id: "security", name: "Security", focus: "Contract permissions, token controls and security evidence.", icon: "shield" },
  { id: "liquidity", name: "Liquidity", focus: "Available liquidity, quote quality and price impact.", icon: "layers" },
  { id: "redteam", name: "Red team", focus: "Contradictions, missing evidence and adversarial review.", icon: "search" },
  { id: "simulation", name: "Simulation", focus: "Stress scenarios, assumptions and potential downside.", icon: "sparkles" },
  { id: "decision", name: "Decision", focus: "A recommendation subject to deterministic policy.", icon: "check" },
];
