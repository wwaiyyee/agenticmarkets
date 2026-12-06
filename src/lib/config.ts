import "server-only";
import { z } from "zod";
import { ConfigError, ServiceUnavailableError } from "./errors";

const OptionalTrimmedString = z
  .string()
  .optional()
  .transform(value => {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const StrictBooleanFlag = z
  .string()
  .optional()
  .transform((value, ctx) => {
    if (value === undefined || value.trim() === "") return false;
    const normalized = value.trim();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Expected strict boolean string "true" or "false"',
    });
    return z.NEVER;
  });

const PositiveIntWithDefault = (fallback: number) =>
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined || value.trim() === "") return fallback;
      if (!/^[1-9]\d*$/.test(value.trim()) || !Number.isSafeInteger(Number(value.trim()))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Expected positive safe integer string",
        });
        return z.NEVER;
      }
      return Number(value.trim());
    });

const ServerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).optional().default("development"),
  MONGODB_URI: OptionalTrimmedString,
  MONGODB_DATABASE: OptionalTrimmedString.transform(value => value ?? "aura"),
  OPENAI_API_KEY: OptionalTrimmedString,
  OPENAI_MODEL: OptionalTrimmedString,
  SEPOLIA_RPC_URL: OptionalTrimmedString,
  AUTH_SECRET: OptionalTrimmedString.refine(value => !value || value.length >= 32, {
    message: "AUTH_SECRET must be at least 32 characters when configured",
  }),
  APP_ORIGIN: OptionalTrimmedString.refine(
    value => {
      if (!value) return true;
      try {
        const parsed = new URL(value);
        return (parsed.protocol === "http:" || parsed.protocol === "https:") && !parsed.username && !parsed.password;
      } catch {
        return false;
      }
    },
    { message: "APP_ORIGIN must be a valid http(s) origin URL" },
  ).transform(value => (value ? new URL(value).origin : undefined)),
  ENS_PARENT_NAME: OptionalTrimmedString,
  ENS_AGENT_KEYS_JSON: OptionalTrimmedString,
  UNISWAP_API_KEY: OptionalTrimmedString,
  HEDERA_ACCOUNT_ID: OptionalTrimmedString,
  HEDERA_PRIVATE_KEY: OptionalTrimmedString,
  HEDERA_TOPIC_ID: OptionalTrimmedString,
  HEDERA_MIRROR_URL: OptionalTrimmedString,
  HEDERA_AGENT_ACCOUNT_ID: OptionalTrimmedString,
  HEDERA_AGENT_PRIVATE_KEY: OptionalTrimmedString,
  SAUCERSWAP_API_KEY: OptionalTrimmedString,
  PRICE_SOURCE_ID: OptionalTrimmedString,
  PREDICTION_WINDOW_SECONDS: PositiveIntWithDefault(1800),
  ENABLE_TESTNET_EXECUTION: StrictBooleanFlag,
  ENABLE_AUTONOMOUS_EXECUTION: StrictBooleanFlag,
  /** Testnet demo only: lets the owner execute a policy REVIEW (never REJECT). Recorded on HCS. Off by default. */
  ENABLE_DEMO_REVIEW_OVERRIDE: StrictBooleanFlag,
  /** User-paid AURA fees on Hedera Testnet (analysis fee, swap fee), verified on chain. Off by default. */
  ENABLE_SERVICE_FEES: StrictBooleanFlag,
  AURA_FEE_RECIPIENT_ACCOUNT_ID: OptionalTrimmedString,
  AURA_ANALYSIS_FEE_TINYBARS: PositiveIntWithDefault(100_000_000),
  AURA_SWAP_FEE_BPS: PositiveIntWithDefault(30),
}).superRefine((config, ctx) => {
  if (config.ENABLE_SERVICE_FEES && !/^0\.0\.\d+$/.test(config.AURA_FEE_RECIPIENT_ACCOUNT_ID ?? config.HEDERA_AGENT_ACCOUNT_ID ?? "")) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["AURA_FEE_RECIPIENT_ACCOUNT_ID"], message: "Service fees need a Hedera treasury account (AURA_FEE_RECIPIENT_ACCOUNT_ID or HEDERA_AGENT_ACCOUNT_ID)" });
  }
  if (config.AURA_SWAP_FEE_BPS > 1000) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["AURA_SWAP_FEE_BPS"], message: "Swap fee cannot exceed 10%" });
  }
  if (config.NODE_ENV === "production" && config.APP_ORIGIN?.startsWith("http://")) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["APP_ORIGIN"], message: "Production authentication requires an HTTPS origin" });
  }
  if (config.ENABLE_AUTONOMOUS_EXECUTION && !config.ENABLE_TESTNET_EXECUTION) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["ENABLE_AUTONOMOUS_EXECUTION"], message: "Autonomous execution also requires ENABLE_TESTNET_EXECUTION" });
  }
  if (config.ENABLE_DEMO_REVIEW_OVERRIDE && !config.ENABLE_TESTNET_EXECUTION) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["ENABLE_DEMO_REVIEW_OVERRIDE"], message: "The demo review override also requires ENABLE_TESTNET_EXECUTION" });
  }
});

export type ServerConfig = z.infer<typeof ServerEnvSchema>;

export function loadServerConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const parsed = ServerEnvSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new ConfigError(`Invalid server configuration: ${details}`);
  }
  return parsed.data;
}

export function requireDatabaseConfig(config: ServerConfig): { uri: string; database: string } {
  if (!config.MONGODB_URI) {
    throw new ServiceUnavailableError("Database unavailable: MONGODB_URI is not configured.");
  }
  return { uri: config.MONGODB_URI, database: config.MONGODB_DATABASE };
}

export function requireAuthConfig(config: ServerConfig): { secret: string; appOrigin: string } {
  if (!config.AUTH_SECRET || !config.APP_ORIGIN) {
    throw new ServiceUnavailableError("Authentication unavailable: AUTH_SECRET and APP_ORIGIN must be configured.");
  }
  return { secret: config.AUTH_SECRET, appOrigin: config.APP_ORIGIN };
}

export type IntegrationReadiness = {
  database: boolean;
  auth: boolean;
  ai: boolean;
  ens: boolean;
  uniswap: boolean;
  hederaHcs: boolean;
  saucerswap: boolean;
  testnetExecutionEnabled: boolean;
  autonomousExecutionEnabled: boolean;
};

export function getIntegrationReadiness(config: ServerConfig): IntegrationReadiness {
  return {
    database: Boolean(config.MONGODB_URI),
    auth: Boolean(config.MONGODB_URI && config.AUTH_SECRET && config.APP_ORIGIN),
    ai: Boolean(config.OPENAI_API_KEY && config.OPENAI_MODEL),
    ens: Boolean(config.SEPOLIA_RPC_URL && config.ENS_PARENT_NAME && config.ENS_AGENT_KEYS_JSON),
    uniswap: Boolean(config.MONGODB_URI && config.UNISWAP_API_KEY && config.SEPOLIA_RPC_URL),
    hederaHcs: Boolean(config.MONGODB_URI && config.HEDERA_ACCOUNT_ID && config.HEDERA_PRIVATE_KEY && config.HEDERA_TOPIC_ID),
    saucerswap: Boolean(
      config.MONGODB_URI && config.HEDERA_AGENT_ACCOUNT_ID && config.HEDERA_AGENT_ACCOUNT_ID !== config.HEDERA_ACCOUNT_ID,
    ),
    testnetExecutionEnabled: config.ENABLE_TESTNET_EXECUTION,
    autonomousExecutionEnabled: config.ENABLE_AUTONOMOUS_EXECUTION,
  };
}
