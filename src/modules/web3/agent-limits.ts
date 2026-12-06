import { z } from "zod";

/**
 * Autonomous SaucerSwap lane limits. Defaults are the proposed demo caps from IMPLEMENTATION.md
 * section 9 plus conservative transaction settings. Operators may raise them for testnet
 * testing through server-only environment variables, but never beyond the hard ceilings.
 * These are testnet safeguards, not production risk limits.
 */
export type AgentLaneLimits = {
  maxAmountInTinybars: bigint;
  /** Fee-inclusive spend allowed per UTC day: sum of amountIn + maxTxFee over reservations. */
  dailyLimitTinybars: bigint;
  maxSlippageBps: number;
  /** Gas limit for the router call. A live swap used 144,175 gas. Hedera charges at least 80% of the limit. */
  gasLimit: number;
  /** Maximum network fee the trading account will pay for one swap transaction. */
  maxTxFeeTinybars: bigint;
  killSwitch: boolean;
};

export const AGENT_LIMIT_DEFAULTS: AgentLaneLimits = {
  maxAmountInTinybars: 500_000_000n, // 5 HBAR
  dailyLimitTinybars: 2_000_000_000n, // 20 HBAR
  maxSlippageBps: 100,
  gasLimit: 300_000,
  maxTxFeeTinybars: 200_000_000n, // 2 HBAR
  killSwitch: false,
};

export const AGENT_LIMIT_CEILINGS = {
  maxAmountInTinybars: 10_000_000_000n, // 100 HBAR
  dailyLimitTinybars: 50_000_000_000n, // 500 HBAR
  maxSlippageBps: 1_000,
  gasLimit: 2_000_000,
  maxTxFeeTinybars: 2_000_000_000n, // 20 HBAR
} as const;

const Integer = z.string().trim().regex(/^[1-9]\d*$/, "Expected a positive integer");
const Flag = z.enum(["true", "false"]);

export const AGENT_LIMIT_ENV = {
  maxAmountInTinybars: "AURA_AGENT_MAX_SWAP_TINYBARS",
  dailyLimitTinybars: "AURA_AGENT_DAILY_LIMIT_TINYBARS",
  maxSlippageBps: "AURA_AGENT_MAX_SLIPPAGE_BPS",
  gasLimit: "AURA_AGENT_GAS_LIMIT",
  maxTxFeeTinybars: "AURA_AGENT_MAX_TX_FEE_TINYBARS",
  killSwitch: "AURA_AGENT_KILL_SWITCH",
} as const;

export class AgentLimitConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentLimitConfigError";
  }
}

/** Parse limits from server environment; any invalid or over-ceiling value fails closed at startup. */
export function loadAgentLaneLimits(env: Record<string, string | undefined> = process.env): AgentLaneLimits {
  function read(name: string): string | undefined {
    const value = env[name];
    return value === undefined || value.trim() === "" ? undefined : value;
  }
  function bigintOf(key: "maxAmountInTinybars" | "dailyLimitTinybars" | "maxTxFeeTinybars"): bigint {
    const raw = read(AGENT_LIMIT_ENV[key]);
    if (raw === undefined) return AGENT_LIMIT_DEFAULTS[key];
    const parsed = Integer.safeParse(raw);
    if (!parsed.success) throw new AgentLimitConfigError(`${AGENT_LIMIT_ENV[key]} must be a positive integer of tinybars`);
    const value = BigInt(parsed.data);
    if (value > AGENT_LIMIT_CEILINGS[key]) throw new AgentLimitConfigError(`${AGENT_LIMIT_ENV[key]} exceeds the testnet ceiling`);
    return value;
  }
  function numberOf(key: "maxSlippageBps" | "gasLimit"): number {
    const raw = read(AGENT_LIMIT_ENV[key]);
    if (raw === undefined) return AGENT_LIMIT_DEFAULTS[key];
    const parsed = Integer.safeParse(raw);
    if (!parsed.success || !Number.isSafeInteger(Number(parsed.data))) throw new AgentLimitConfigError(`${AGENT_LIMIT_ENV[key]} must be a positive integer`);
    const value = Number(parsed.data);
    if (value > AGENT_LIMIT_CEILINGS[key]) throw new AgentLimitConfigError(`${AGENT_LIMIT_ENV[key]} exceeds the testnet ceiling`);
    return value;
  }
  const kill = read(AGENT_LIMIT_ENV.killSwitch);
  const killParsed = kill === undefined ? undefined : Flag.safeParse(kill.trim());
  if (killParsed && !killParsed.success) throw new AgentLimitConfigError(`${AGENT_LIMIT_ENV.killSwitch} must be "true" or "false"`);

  const limits: AgentLaneLimits = {
    maxAmountInTinybars: bigintOf("maxAmountInTinybars"),
    dailyLimitTinybars: bigintOf("dailyLimitTinybars"),
    maxSlippageBps: numberOf("maxSlippageBps"),
    gasLimit: numberOf("gasLimit"),
    maxTxFeeTinybars: bigintOf("maxTxFeeTinybars"),
    killSwitch: killParsed?.data === "true",
  };
  if (limits.maxAmountInTinybars + limits.maxTxFeeTinybars > limits.dailyLimitTinybars) {
    throw new AgentLimitConfigError("The daily limit must cover at least one maximum swap plus its maximum fee");
  }
  return limits;
}
