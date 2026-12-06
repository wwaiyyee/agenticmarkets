import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { SetupPlan, planDigest } from "./setup-plan.mjs";

const Attempt = z.object({
  version: z.literal(1), state: z.literal("MAY_HAVE_SUBMITTED"), action: z.enum(["create", "message"]),
  planHash: z.string().regex(/^[a-f0-9]{64}$/),
  transactionId: z.string().regex(/^0\.0\.[1-9]\d{0,18}@\d+\.\d{9}$/),
  unsignedHash: z.string().regex(/^[a-f0-9]{64}$/),
  topicId: z.string().regex(/^0\.0\.[1-9]\d{0,18}$/).optional(),
}).strict();

/** @param {unknown} error @param {string} code */
function hasCode(error, code) { return error !== null && typeof error === "object" && "code" in error && error.code === code; }

/** Local single-host smoke journal only; application persistence must use MongoDB.
 * Files are exclusive, immutable reservations. Never delete one to retry a payment.
 * @param {string} directory */
export async function openSetupJournal(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const info = await lstat(directory);
  if (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077) !== 0) throw new Error("Setup journal must be a private directory");

  /** @param {string} name */
  async function read(name) {
    let handle;
    try { handle = await open(join(directory, name), constants.O_RDONLY | constants.O_NOFOLLOW); }
    catch (error) { if (hasCode(error, "ENOENT")) return null; throw new Error("Setup journal unavailable"); }
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 16_384 || (stat.mode & 0o077) !== 0) throw new Error();
      return /** @type {unknown} */ (JSON.parse(await handle.readFile("utf8")));
    } catch { throw new Error("Setup journal invalid; preserve it for reconciliation"); }
    finally { await handle.close(); }
  }

  /** A crash during this write leaves a blocking file, never permission to resubmit.
   * @param {string} name @param {unknown} value */
  async function writeOnce(name, value) {
    let handle;
    try { handle = await open(join(directory, name), "wx", 0o600); }
    catch (error) { if (hasCode(error, "EEXIST")) return false; throw new Error("Cannot reserve setup operation"); }
    try { await handle.writeFile(`${JSON.stringify(value)}\n`); await handle.sync(); }
    finally { await handle.close(); }
    const parent = await open(directory, constants.O_RDONLY);
    try { await parent.sync(); } finally { await parent.close(); }
    return true;
  }

  async function readPlan() {
    const value = await read("plan.json");
    if (value === null) return null;
    const parsed = SetupPlan.safeParse(value);
    if (!parsed.success) throw new Error("Setup plan invalid; preserve the journal");
    return parsed.data;
  }

  /** @param {z.infer<typeof SetupPlan>} plan */
  async function savePlan(plan) {
    await writeOnce("plan.json", SetupPlan.parse(plan));
    const saved = await readPlan();
    if (!saved || planDigest(saved) !== planDigest(plan)) throw new Error("A different setup plan already exists");
    return saved;
  }

  /** @param {z.infer<typeof SetupPlan>} plan @param {"create" | "message"} action */
  async function readAttempt(plan, action) {
    const saved = await readPlan();
    if (!saved || planDigest(saved) !== planDigest(plan)) throw new Error("Setup plan mismatch");
    const raw = await read(`${action}.json`);
    if (raw === null) return null;
    const parsed = Attempt.safeParse(raw);
    if (!parsed.success) throw new Error("Setup attempt invalid; preserve it for reconciliation");
    const attempt = parsed.data;
    if (attempt.action !== action || attempt.planHash !== planDigest(plan) ||
        attempt.transactionId.split("@")[0] !== plan.payerAccountId ||
        (action === "create" ? attempt.topicId !== undefined : attempt.topicId === undefined)) {
      throw new Error("Setup attempt does not match approved plan");
    }
    return attempt;
  }

  /** @param {z.infer<typeof SetupPlan>} plan @param {z.infer<typeof Attempt>} attempt */
  async function reserve(plan, attempt) {
    const parsed = Attempt.parse(attempt);
    if (await readAttempt(plan, parsed.action)) return false;
    if (parsed.planHash !== planDigest(plan) || parsed.transactionId.split("@")[0] !== plan.payerAccountId ||
        (parsed.action === "create" ? parsed.topicId !== undefined : parsed.topicId === undefined)) throw new Error("Invalid setup reservation");
    return writeOnce(`${parsed.action}.json`, parsed);
  }
  return { readPlan, savePlan, readAttempt, reserve };
}

/** Reserve durably BEFORE a signature/network call. Existing attempts only reconcile.
 * @param {Awaited<ReturnType<typeof openSetupJournal>>} journal
 * @param {z.infer<typeof SetupPlan>} plan
 * @param {z.infer<typeof Attempt>} attempt
 * @param {() => Promise<void>} submit */
export async function submitOnce(journal, plan, attempt, submit) {
  if (!await journal.reserve(plan, attempt)) return { submitted: false, reconciliationRequired: true };
  try { await submit(); return { submitted: true, reconciliationRequired: true }; }
  catch { return { submitted: "UNKNOWN", reconciliationRequired: true }; }
}
