import { describe, expect, it } from "vitest";
import { AGENT_LIMIT_DEFAULTS, loadAgentLaneLimits } from "@/modules/web3/agent-limits";
import { checkAgentIntent } from "@/modules/web3/guard";

describe("autonomous lane limits", () => {
  it("uses the documented defaults when nothing is configured", () => {
    expect(loadAgentLaneLimits({})).toEqual(AGENT_LIMIT_DEFAULTS);
    expect(loadAgentLaneLimits({ AURA_AGENT_MAX_SWAP_TINYBARS: "  " })).toEqual(AGENT_LIMIT_DEFAULTS);
  });

  it("accepts larger testing limits within the ceilings", () => {
    expect(loadAgentLaneLimits({
      AURA_AGENT_MAX_SWAP_TINYBARS: "2000000000", AURA_AGENT_DAILY_LIMIT_TINYBARS: "20000000000", AURA_AGENT_MAX_SLIPPAGE_BPS: "300",
      AURA_AGENT_GAS_LIMIT: "600000", AURA_AGENT_MAX_TX_FEE_TINYBARS: "500000000", AURA_AGENT_KILL_SWITCH: "false",
    })).toEqual({ maxAmountInTinybars: 2_000_000_000n, dailyLimitTinybars: 20_000_000_000n, maxSlippageBps: 300, gasLimit: 600_000, maxTxFeeTinybars: 500_000_000n, killSwitch: false });
    expect(loadAgentLaneLimits({ AURA_AGENT_KILL_SWITCH: "true" }).killSwitch).toBe(true);
  });

  it.each([
    ["non-integer amount", { AURA_AGENT_MAX_SWAP_TINYBARS: "1.5" }],
    ["negative slippage", { AURA_AGENT_MAX_SLIPPAGE_BPS: "-1" }],
    ["zero gas", { AURA_AGENT_GAS_LIMIT: "0" }],
    ["amount above ceiling", { AURA_AGENT_MAX_SWAP_TINYBARS: "10000000001" }],
    ["daily above ceiling", { AURA_AGENT_DAILY_LIMIT_TINYBARS: "50000000001" }],
    ["slippage above ceiling", { AURA_AGENT_MAX_SLIPPAGE_BPS: "1001" }],
    ["gas above ceiling", { AURA_AGENT_GAS_LIMIT: "2000001" }],
    ["fee above ceiling", { AURA_AGENT_MAX_TX_FEE_TINYBARS: "2000000001" }],
    ["daily below one swap", { AURA_AGENT_MAX_SWAP_TINYBARS: "2000000000" }],
    ["ambiguous kill switch", { AURA_AGENT_KILL_SWITCH: "yes" }],
  ])("fails closed on %s", (_label, env) => {
    expect(() => loadAgentLaneLimits(env)).toThrow();
  });

  it("feeds configured caps and the kill switch into the guard", () => {
    const blocked = checkAgentIntent({}, {
      now: 0, executionEnabled: true, autonomousEnabled: true, killSwitch: false, tradingAccountId: "0.0.1", quote: null, decisionAudit: null,
      limits: { ...AGENT_LIMIT_DEFAULTS, killSwitch: true },
    });
    expect(blocked).toMatchObject({ allowed: false });
    expect((blocked as { violations: string[] }).violations).toContain("Autonomous execution kill switch is active.");
  });
});
