import { z } from "zod";

/** Public structure only; no graph state, prompts, forecasts or credentials. */
export const GraphTopologySchema = z.object({
  nodes: z.array(z.string().min(1)).max(40),
  edges: z.array(z.object({ source: z.string(), target: z.string(), conditional: z.boolean() })).max(100),
  mermaid: z.string().max(30000),
}).strict();
export type GraphTopology = z.infer<typeof GraphTopologySchema>;
