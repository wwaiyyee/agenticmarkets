import { z } from "zod";

export const AIConfigSchema = z.object({
  openAiApiKey: z.string().min(1).optional(),
  openAiModel: z.string().min(1).default("gpt-4o-mini"),
  maxCollaborationRounds: z.number().int().min(0).max(5).default(2),
  maxReinvestigationRounds: z.number().int().min(0).max(5).default(2),
  maxLlmCalls: z.number().int().min(0).max(50).default(18),
  maxTokenBudget: z.number().int().min(0).max(500_000).default(120_000),
  maxDurationMs: z.number().int().min(1000).max(300_000).default(90_000),
  toolTimeoutMs: z.number().int().min(500).max(60_000).default(15_000),
});

export type AIConfig = z.infer<typeof AIConfigSchema>;

function parseOptionalPositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw || !/^\d+$/.test(raw.trim())) return fallback;
  const parsed = Number(raw.trim());
  return Number.isSafeInteger(parsed) ? parsed : fallback;
}

export function loadAIConfig(env: Record<string, string | undefined> = process.env): AIConfig {
  const apiKey = env.OPENAI_API_KEY?.trim();
  const model = env.OPENAI_MODEL?.trim();
  return AIConfigSchema.parse({
    openAiApiKey: apiKey && apiKey.length > 0 ? apiKey : undefined,
    openAiModel: model && model.length > 0 ? model : "gpt-4o-mini",
    maxCollaborationRounds: parseOptionalPositiveInt(env.AI_MAX_COLLABORATION_ROUNDS, 2),
    maxReinvestigationRounds: parseOptionalPositiveInt(env.AI_MAX_REINVESTIGATION_ROUNDS, 2),
    maxLlmCalls: parseOptionalPositiveInt(env.AI_MAX_LLM_CALLS, 18),
    maxTokenBudget: parseOptionalPositiveInt(env.AI_MAX_TOKEN_BUDGET, 120_000),
    maxDurationMs: parseOptionalPositiveInt(env.AI_MAX_DURATION_MS, 90_000),
    toolTimeoutMs: parseOptionalPositiveInt(env.AI_TOOL_TIMEOUT_MS, 15_000),
  });
}
