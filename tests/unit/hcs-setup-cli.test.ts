import { beforeEach, describe, expect, it, vi } from "vitest";
import { PrivateKey, Transaction, TopicCreateTransaction, TopicMessageSubmitTransaction } from "@hiero-ledger/sdk";
import { makeSetupPlan, planDigest } from "../../scripts/hedera/setup-plan.mjs";
import { runSetup } from "../../scripts/hedera/hcs-setup.mjs";
import { verifyHederaSigner } from "../../scripts/hedera/verify-signer.mjs";
import { readHcsMessageProof, readHcsTransaction, verifyRestrictedSetupTopic, HcsProofError } from "@/modules/web3/hedera/mirror";

vi.mock("../../scripts/hedera/verify-signer.mjs", () => ({ verifyHederaSigner: vi.fn() }));
vi.mock("@/modules/web3/hedera/mirror", async importOriginal => ({ ...await importOriginal<typeof import("@/modules/web3/hedera/mirror")>(),
  readHcsMessageProof: vi.fn(), readHcsTransaction: vi.fn(), verifyRestrictedSetupTopic: vi.fn(),
}));
const state = vi.hoisted(() => ({ plan: null as ReturnType<typeof makeSetupPlan> | null, attempts: new Map<string, unknown>() }));
vi.mock("../../scripts/hedera/setup-journal.mjs", async importOriginal => ({
  ...await importOriginal<typeof import("../../scripts/hedera/setup-journal.mjs")>(),
  openSetupJournal: async () => ({
    readPlan: async () => state.plan,
    savePlan: async (plan: ReturnType<typeof makeSetupPlan>) => (state.plan = plan),
    readAttempt: async (_plan: unknown, action: string) => state.attempts.get(action) ?? null,
    reserve: async (_plan: unknown, attempt: { action: string }) => {
      if (state.attempts.has(attempt.action)) return false;
      state.attempts.set(attempt.action, attempt); return true;
    },
  }),
}));
const key = PrivateKey.generateECDSA(); // Ephemeral test-only signer; never sent to a provider.
const env = { HEDERA_ACCOUNT_ID: "0.0.123", HEDERA_PRIVATE_KEY: key.toStringRaw() };
const plan = makeSetupPlan(env.HEDERA_ACCOUNT_ID, key.publicKey.toStringRaw(), "11111111-1111-4111-8111-111111111111");

beforeEach(() => {
  vi.restoreAllMocks(); vi.clearAllMocks(); state.plan = plan; state.attempts.clear();
  vi.mocked(verifyHederaSigner).mockResolvedValue({ status: "PASS", binding: "CURRENT_KEY_MATCH", scope: "READ_ONLY_HEDERA_SIGNER_CHECK", network: "hedera-testnet", checkedAt: "2026-12-06T00:00:00Z", signingPerformed: false, executionAuthorized: false,
    preflight: { scope: "READ_ONLY_HEDERA_PREFLIGHT", network: "hedera-testnet", checkedAt: "2026-12-06T00:00:00Z", status: "PASS", signingKeyVerification: "NOT_PERFORMED", hcsSubmission: "NOT_PERFORMED", executionAuthorized: false,
      checks: [{ name: "auditAccount", status: "PASS", detail: "test fixture", evidence: { balanceTinybars: "500000000" } }] } });
  vi.mocked(readHcsTransaction).mockResolvedValue({ transactionId: "0.0.123@1700000000.123456789", payerAccountId: "0.0.123", entityId: "0.0.456", consensusTimestamp: "1700000001.123456789", chargedFeeTinybars: "1000" });
  vi.mocked(verifyRestrictedSetupTopic).mockResolvedValue({ topicId: "0.0.456", restricted: true, customFees: false });
  vi.mocked(readHcsMessageProof).mockResolvedValue({ status: "VERIFIED", provenance: "LIVE", network: "hedera-testnet", topicId: "0.0.456", transactionId: "0.0.123@1700000002.123456789", payerAccountId: "0.0.123", sequenceNumber: "1", consensusTimestamp: "1700000003.123456789", messageHash: "a".repeat(64), chargedFeeTinybars: "1000" });
  vi.spyOn(Transaction.prototype, "sign").mockImplementation(async function (this: Transaction) { return this; });
  // Simulate accepted transactions whose transport response was lost. Mirror fixtures
  // supply subsequent consensus evidence; SDK execute must never reach the network.
  vi.spyOn(TopicCreateTransaction.prototype, "execute").mockRejectedValue(new Error("transport response lost"));
  vi.spyOn(TopicMessageSubmitTransaction.prototype, "execute").mockRejectedValue(new Error("transport response lost"));
});

describe("HCS setup command authorization and recovery", () => {
  it("defaults to a public plan without signatures or network submissions", async () => {
    const result = await runSetup([], env);
    expect(result.status).toBe("AWAITING_AUTHORIZATION");
    expect(JSON.stringify(result)).not.toContain(env.HEDERA_PRIVATE_KEY);
    expect(Transaction.prototype.sign).not.toHaveBeenCalled();
    expect(TopicCreateTransaction.prototype.execute).not.toHaveBeenCalled();
  });
  it.each([{ args: ["--apply"] }, { args: ["--apply", "b".repeat(64)] }, { args: ["--apply", planDigest(plan), "extra"] }, { args: ["--unknown"] }])("rejects absent/wrong approval and unexpected flags %j", async ({ args }) => {
    await expect(runSetup(args, env)).rejects.toThrow();
    expect(Transaction.prototype.sign).not.toHaveBeenCalled();
  });
  it("reconciles accepted-but-unknown responses and never resubmits on restart", async () => {
    expect((await runSetup(["--apply", planDigest(plan)], env)).status).toBe("VERIFIED");
    expect((await runSetup(["--apply", planDigest(plan)], env)).status).toBe("VERIFIED");
    expect(Transaction.prototype.sign).toHaveBeenCalledTimes(2);
    expect(TopicCreateTransaction.prototype.execute).toHaveBeenCalledTimes(1);
    expect(TopicMessageSubmitTransaction.prototype.execute).toHaveBeenCalledTimes(1);
  });
  it("does not submit a message until topic creation and permission proof are available", async () => {
    vi.mocked(readHcsTransaction).mockRejectedValue(new HcsProofError("NOT_INDEXED"));
    expect((await runSetup(["--apply", planDigest(plan)], env)).status).toBe("RECONCILE_REQUIRED");
    await runSetup(["--apply", planDigest(plan)], env);
    expect(TopicCreateTransaction.prototype.execute).toHaveBeenCalledTimes(1);
    expect(TopicMessageSubmitTransaction.prototype.execute).not.toHaveBeenCalled();
  });
  it("rejects changed topic permissions before message signing", async () => {
    vi.mocked(verifyRestrictedSetupTopic).mockRejectedValue(new HcsProofError("INVALID_PROOF"));
    expect((await runSetup(["--apply", planDigest(plan)], env)).status).toBe("RECONCILE_REQUIRED");
    expect(TopicMessageSubmitTransaction.prototype.execute).not.toHaveBeenCalled();
  });
  it("reconciliation never reads a private key or signs", async () => {
    expect((await runSetup(["--reconcile"], {})).status).toBe("NOT_SUBMITTED");
    expect(verifyHederaSigner).not.toHaveBeenCalled();
    expect(Transaction.prototype.sign).not.toHaveBeenCalled();
  });
  it("rejects a changed configured signer", async () => {
    await expect(runSetup(["--apply", planDigest(plan)], { ...env, HEDERA_ACCOUNT_ID: "0.0.999" })).rejects.toThrow("changed");
    expect(Transaction.prototype.sign).not.toHaveBeenCalled();
  });
  it("permits hollow completion for creation but requires the recorded current key before messaging", async () => {
    const current = await verifyHederaSigner(env);
    vi.mocked(verifyHederaSigner).mockResolvedValue({ ...current, binding: "HOLLOW_ALIAS_MATCH", status: "BLOCKED" });
    await expect(runSetup(["--apply", planDigest(plan)], env)).rejects.toThrow("Signer");
    expect(TopicCreateTransaction.prototype.execute).toHaveBeenCalledTimes(1);
    expect(TopicMessageSubmitTransaction.prototype.execute).not.toHaveBeenCalled();
  });
  it("rejects insufficient observed funds before reserving or signing", async () => {
    const current = await verifyHederaSigner(env);
    current.preflight.checks[0].evidence = { balanceTinybars: "1" };
    vi.mocked(verifyHederaSigner).mockResolvedValue(current);
    await expect(runSetup(["--apply", planDigest(plan)], env)).rejects.toThrow("balance");
    expect(state.attempts.size).toBe(0);
    expect(Transaction.prototype.sign).not.toHaveBeenCalled();
  });
});
