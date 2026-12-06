import { mkdtemp, readFile, rm, writeFile, symlink, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeSetupPlan, planDigest } from "../../scripts/hedera/setup-plan.mjs";
import { openSetupJournal, submitOnce } from "../../scripts/hedera/setup-journal.mjs";

const plan = makeSetupPlan("0.0.123", "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798", "11111111-1111-4111-8111-111111111111");
const attempt = { version: 1 as const, state: "MAY_HAVE_SUBMITTED" as const, action: "create" as const, planHash: planDigest(plan), transactionId: "0.0.123@1700000000.123456789", unsignedHash: "a".repeat(64) };
const directories: string[] = [];
afterEach(async () => { await Promise.all(directories.splice(0).map(path => rm(path, { recursive: true, force: true }))); });
async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "aura-hcs-test-"));
  directories.push(directory);
  const journal = await openSetupJournal(directory);
  await journal.savePlan(plan);
  return { directory, journal };
}

describe("durable HCS setup reservations", () => {
  it("flushes the reservation before calling the submitter", async () => {
    const { directory, journal } = await setup();
    const submit = vi.fn(async () => {
      expect(JSON.parse(await readFile(join(directory, "create.json"), "utf8"))).toEqual(attempt);
    });
    expect(await submitOnce(journal, plan, attempt, submit)).toMatchObject({ submitted: true });
    expect(submit).toHaveBeenCalledTimes(1);
  });
  it("allows only one concurrent submission", async () => {
    const { journal } = await setup();
    const submit = vi.fn(async () => undefined);
    await Promise.all(Array.from({ length: 12 }, () => submitOnce(journal, plan, attempt, submit)));
    expect(submit).toHaveBeenCalledTimes(1);
  });
  it("retains uncertainty after an error and blocks a new transaction ID on restart", async () => {
    const { directory, journal } = await setup();
    const submit = vi.fn(async () => { throw new Error("private RPC details"); });
    expect(await submitOnce(journal, plan, attempt, submit)).toEqual({ submitted: "UNKNOWN", reconciliationRequired: true });
    const restarted = await openSetupJournal(directory);
    await submitOnce(restarted, plan, { ...attempt, transactionId: "0.0.123@1700000001.123456789" }, submit);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(await restarted.readAttempt(plan, "create")).toEqual(attempt);
  });
  it("does not resubmit after a crash between reservation and signing", async () => {
    const { directory, journal } = await setup();
    await journal.reserve(plan, attempt);
    const submit = vi.fn(async () => undefined);
    await submitOnce(await openSetupJournal(directory), plan, attempt, submit);
    expect(submit).not.toHaveBeenCalled();
  });
  it("fails closed on a truncated reservation", async () => {
    const { directory, journal } = await setup();
    await writeFile(join(directory, "create.json"), '{"version":', { mode: 0o600 });
    const submit = vi.fn(async () => undefined);
    await expect(submitOnce(journal, plan, attempt, submit)).rejects.toThrow("preserve");
    expect(submit).not.toHaveBeenCalled();
  });
  it("rejects plan replacement and mismatched payer/hash", async () => {
    const { journal } = await setup();
    await expect(journal.savePlan({ ...plan, payerAccountId: "0.0.999" })).rejects.toThrow("different");
    await expect(journal.reserve(plan, { ...attempt, transactionId: "0.0.999@1700000000.123456789" })).rejects.toThrow();
    await expect(journal.reserve(plan, { ...attempt, planHash: "b".repeat(64) })).rejects.toThrow();
  });
  it("requires the message topic and rejects topics on creation attempts", async () => {
    const { journal } = await setup();
    await expect(journal.reserve(plan, { ...attempt, topicId: "0.0.456" })).rejects.toThrow();
    await expect(journal.reserve(plan, { ...attempt, action: "message" })).rejects.toThrow();
  });
  it("rejects symlinked state files and broadly readable directories", async () => {
    const { directory, journal } = await setup();
    await symlink(join(directory, "plan.json"), join(directory, "create.json"));
    await expect(journal.readAttempt(plan, "create")).rejects.toThrow();
    await chmod(directory, 0o755);
    await expect(openSetupJournal(directory)).rejects.toThrow("private directory");
  });
});
