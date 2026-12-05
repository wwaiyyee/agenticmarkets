import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { PrivateKey, TransactionId } from "@hiero-ledger/sdk";
import { verifyHederaSigner } from "./verify-signer.mjs";
import { buildSetupTransaction, makeSetupPlan, planDigest, setupClient, setupMessage } from "./setup-plan.mjs";
import { openSetupJournal, submitOnce } from "./setup-journal.mjs";
import { readHcsMessageProof, readHcsTransaction, verifyRestrictedSetupTopic, HcsProofError } from "../../src/modules/web3/hedera/mirror.ts";

const JOURNAL = resolve(dirname(fileURLToPath(import.meta.url)), "../../.env.hcs-setup");
/** @typedef {ReturnType<typeof makeSetupPlan>} Plan */

/** @param {Record<string, string | undefined>} env @param {Plan | null} plan @param {boolean} allowHollow */
async function checkSigner(env, plan, allowHollow) {
  const result = await verifyHederaSigner(env);
  if (result.preflight.status !== "PASS" || !(result.binding === "CURRENT_KEY_MATCH" || (allowHollow && result.binding === "HOLLOW_ALIAS_MATCH"))) {
    throw new Error("Signer or Testnet preflight unavailable; no new submission allowed");
  }
  const key = PrivateKey.fromStringECDSA((env.HEDERA_PRIVATE_KEY ?? "").trim().replace(/^0x/, ""));
  const payer = env.HEDERA_ACCOUNT_ID?.trim() ?? "";
  if (plan && (payer !== plan.payerAccountId || key.publicKey.toStringRaw() !== plan.publicKey)) throw new Error("Configured signer changed; preserve the setup journal");
  const balance = result.preflight.checks.find(check => check.name === "auditAccount")?.evidence?.balanceTinybars;
  if (!balance || BigInt(balance) < (allowHollow ? 300000000n : 100000000n)) throw new Error("Insufficient observed balance for setup fee caps");
  return { key, payer, needsAccountCompletion: result.binding === "HOLLOW_ALIAS_MATCH" };
}

/** No private key or signed bytes are included in the review output.
 * @param {Plan} plan @param {boolean} needsAccountCompletion */
export function describeSetup(plan, needsAccountCompletion) {
  return { status: "AWAITING_AUTHORIZATION", network: plan.network, payerAccountId: plan.payerAccountId,
    planHash: planDigest(plan), eventId: plan.operationId, needsAccountCompletion,
    operations: ["Create one restricted HCS topic", "Submit one public AURA_HCS_SETUP message"],
    createMaxFeeHbar: "2", messageMaxFeeHbar: "1", immediateMaxFeeHbar: "3",
    topicAdminAndSubmitKey: "Configured audit account public key",
    autoRenewAccountId: plan.payerAccountId, autoRenewPeriodSeconds: plan.autoRenewPeriodSeconds,
    renewalNotice: "The payer is also the topic renewal account. The 3 HBAR cap covers these two transactions, not future renewal charges.",
    message: setupMessage(plan), signingPerformed: false, executionAuthorized: false,
  };
}

/** @param {Awaited<ReturnType<typeof openSetupJournal>>} journal @param {Plan} plan
 * @param {"create" | "message"} action @param {Record<string, string | undefined>} env @param {string} [topicId] */
async function submitNewAttempt(journal, plan, action, env, topicId) {
  const previous = await journal.readAttempt(plan, action);
  if (previous) return previous;
  if (env.HEDERA_TOPIC_ID?.trim() && env.HEDERA_TOPIC_ID.trim() !== topicId) throw new Error("Existing topic configuration conflicts with this setup");
  const { key } = await checkSigner(env, plan, action === "create");
  const transactionId = TransactionId.generate(plan.payerAccountId).toString();
  const transaction = buildSetupTransaction(plan, action, transactionId, topicId);
  const attempt = { version: /** @type {const} */ (1), state: /** @type {const} */ ("MAY_HAVE_SUBMITTED"), action,
    planHash: planDigest(plan), transactionId, unsignedHash: createHash("sha256").update(transaction.toBytes()).digest("hex"),
    ...(topicId ? { topicId } : {}),
  };
  await submitOnce(journal, plan, attempt, async () => {
    await transaction.sign(key);
    const client = setupClient();
    try { await transaction.execute(client); } finally { client.close(); }
  });
  return await journal.readAttempt(plan, action);
}

/** --plan writes only a public local plan. --reconcile is read-only on chain.
 * --apply requires the exact reviewed plan hash and never resubmits an existing attempt.
 * @param {string[]} args @param {Record<string, string | undefined>} env */
export async function runSetup(args = process.argv.slice(2), env = process.env) {
  const mode = args[0] ?? "--plan";
  if (!(["--plan", "--reconcile", "--apply"].includes(mode)) ||
      (mode === "--apply" ? args.length !== 2 || !/^[a-f0-9]{64}$/.test(args[1]) : args.length > 1)) throw new Error("Use --plan, --reconcile, or --apply <approved-plan-hash>");
  const journal = await openSetupJournal(JOURNAL);
  let plan = await journal.readPlan();
  if (mode === "--plan") {
    if (env.HEDERA_TOPIC_ID?.trim() && !plan) throw new Error("A topic is already configured; do not create another setup plan");
    const signer = await checkSigner(env, plan, true);
    plan ??= await journal.savePlan(makeSetupPlan(signer.payer, signer.key.publicKey.toStringRaw(), randomUUID()));
    return describeSetup(plan, signer.needsAccountCompletion);
  }
  if (!plan) throw new Error("Run --plan first");
  if (mode === "--apply" && args[1] !== planDigest(plan)) throw new Error("Approval hash does not match the saved plan");
  const base = { network: plan.network, planHash: planDigest(plan), eventId: plan.operationId, executionAuthorized: false };
  const create = mode === "--apply" ? await submitNewAttempt(journal, plan, "create", env) : await journal.readAttempt(plan, "create");
  if (!create) return { ...base, status: "NOT_SUBMITTED" };
  try {
    const created = await readHcsTransaction(create.transactionId, "CONSENSUSCREATETOPIC");
    if (BigInt(created.chargedFeeTinybars) > BigInt(plan.createMaxFeeTinybars)) throw new Error("Creation fee exceeds reviewed limit");
    const topicId = created.entityId;
    await verifyRestrictedSetupTopic({ topicId, publicKey: plan.publicKey, payerAccountId: plan.payerAccountId,
      memo: `AURA HCS ${plan.operationId}`, createdTimestamp: created.consensusTimestamp });
    const message = mode === "--apply" ? await submitNewAttempt(journal, plan, "message", env, topicId) : await journal.readAttempt(plan, "message");
    if (!message) return { ...base, status: "TOPIC_VERIFIED_MESSAGE_NOT_SUBMITTED", topicId, createTransactionId: create.transactionId };
    if (message.topicId !== topicId) throw new Error("Message reservation does not match the created topic");
    const proof = await readHcsMessageProof({ topicId, transactionId: message.transactionId, message: setupMessage(plan) });
    if (BigInt(proof.chargedFeeTinybars) > BigInt(plan.messageMaxFeeTinybars)) throw new Error("Message fee exceeds reviewed limit");
    return { ...base, status: "VERIFIED", topicId, createTransactionId: create.transactionId,
      createFeeTinybars: created.chargedFeeTinybars, messageProof: proof };
  } catch (error) {
    if (error instanceof HcsProofError) return { ...base, status: "RECONCILE_REQUIRED", reason: error.code, createTransactionId: create.transactionId };
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await runSetup();
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = ["VERIFIED", "AWAITING_AUTHORIZATION"].includes(result.status) ? 0 : 1;
  } catch {
    console.error("HCS setup blocked. Check configuration, approved plan and journal; preserve all existing attempts for reconciliation. No automatic resubmission is permitted.");
    process.exitCode = 1;
  }
}
