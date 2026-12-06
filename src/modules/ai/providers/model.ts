import { ChatOpenAI } from "@langchain/openai";
import type { z } from "zod";
import { loadAIConfig, type AIConfig } from "../config";

export interface UsageMetrics {
  llmConfigured: boolean;
  model: string;
  llmCalls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  budgetExhausted: boolean;
}

export function createInitialUsageMetrics(config: AIConfig = loadAIConfig()): UsageMetrics {
  return {
    llmConfigured: Boolean(config.openAiApiKey),
    model: config.openAiModel,
    llmCalls: 0,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
    budgetExhausted: false,
  };
}

export interface StructuredInvokeInput<T extends z.ZodTypeAny> {
  systemPrompt: string;
  userPrompt: string;
  schema: T;
  schemaName: string;
  signal?: AbortSignal;
}

export interface StructuredInvokeResult<T> {
  ok: true;
  data: T;
  promptTokens: number;
  completionTokens: number;
}

export interface StructuredInvokeFailure {
  ok: false;
  reason: string;
}

export interface AIModelProvider {
  readonly isConfigured: boolean;
  readonly modelName: string;
  invokeStructured<T extends z.ZodTypeAny>(
    input: StructuredInvokeInput<T>,
    usage: UsageMetrics,
  ): Promise<StructuredInvokeResult<z.infer<T>> | StructuredInvokeFailure>;
}

/**
 * Reusable OpenAI structured-output provider.
 * Fails closed (returns `{ ok: false }`) when `OPENAI_API_KEY` is absent,
 * token/call budgets are exhausted, or the provider times out.
 * Never fabricates LLM responses.
 */
export class OpenAIModelProvider implements AIModelProvider {
  readonly isConfigured: boolean;
  readonly modelName: string;
  private readonly config: AIConfig;

  constructor(config: AIConfig = loadAIConfig()) {
    this.config = config;
    this.isConfigured = Boolean(config.openAiApiKey);
    this.modelName = config.openAiModel;
  }

  async invokeStructured<T extends z.ZodTypeAny>(
    input: StructuredInvokeInput<T>,
    usage: UsageMetrics,
  ): Promise<StructuredInvokeResult<z.infer<T>> | StructuredInvokeFailure> {
    if (!this.config.openAiApiKey) {
      return { ok: false, reason: "OPENAI_API_KEY is not configured" };
    }
    if (usage.llmCalls >= this.config.maxLlmCalls) {
      usage.budgetExhausted = true;
      return { ok: false, reason: `Maximum LLM call limit (${this.config.maxLlmCalls}) reached` };
    }
    if (usage.totalTokens >= this.config.maxTokenBudget) {
      usage.budgetExhausted = true;
      return { ok: false, reason: `Maximum token budget (${this.config.maxTokenBudget}) reached` };
    }

    try {
      const llm = new ChatOpenAI({
        apiKey: this.config.openAiApiKey,
        model: this.config.openAiModel,
        temperature: 0.1,
        timeout: this.config.toolTimeoutMs,
        maxRetries: 1,
      });

      const structured = llm.withStructuredOutput(input.schema, {
        name: input.schemaName,
        includeRaw: true,
      });

      const response = await structured.invoke(
        [
          { role: "system", content: input.systemPrompt },
          { role: "user", content: input.userPrompt },
        ],
        input.signal ? { signal: input.signal } : undefined,
      );

      const rawMeta = (response as { raw?: { usage_metadata?: { input_tokens?: number; output_tokens?: number } } })
        .raw?.usage_metadata;
      const promptTokens = rawMeta?.input_tokens ?? 0;
      const completionTokens = rawMeta?.output_tokens ?? 0;

      usage.llmCalls += 1;
      usage.promptTokens += promptTokens;
      usage.completionTokens += completionTokens;
      usage.totalTokens += promptTokens + completionTokens;
      // Approximate gpt-4o-mini blended rate ($0.15/1M in, $0.60/1M out) for telemetry only.
      usage.estimatedCostUsd = Number(
        (usage.estimatedCostUsd + (promptTokens * 0.00000015 + completionTokens * 0.0000006)).toFixed(6),
      );

      const parsed = input.schema.safeParse((response as { parsed?: unknown }).parsed ?? response);
      if (!parsed.success) {
        return { ok: false, reason: `Structured output failed Zod validation: ${parsed.error.message}` };
      }
      return { ok: true, data: parsed.data, promptTokens, completionTokens };
    } catch (error) {
      return {
        ok: false,
        reason: error instanceof Error ? error.message : "OpenAI structured invocation failed",
      };
    }
  }
}
