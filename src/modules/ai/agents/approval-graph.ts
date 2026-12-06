import "server-only";
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import { ApprovedTradeIntentSchema, PolicyDecisionSchema } from "@/shared/schemas";
import { canonicalizeJson, sha256Hex } from "@/shared/canonical";
import type { ENSService, Web3Service } from "@/shared/interfaces";
import type { ApprovedTradeIntent, PolicyDecision, UnsignedTransaction } from "@/shared/types";
import type { TradeAnalysisRecord } from "@/lib/trade-analysis-store";
import { ContinuationSchema, type Continuation } from "@/lib/investigation-review-schema";
import type { ProgressReporter } from "@/lib/investigation-progress";
import { AnalysisResultSchema } from "@/lib/analysis-result-schema";

export interface ApprovalDependencies {
  web3: Web3Service;
  ens: ENSService;
  prepareUserSwap: (intent: ApprovedTradeIntent, owner: string) => Promise<UnsignedTransaction[]>;
  verifyForecast: (record: TradeAnalysisRecord) => Promise<boolean>;
  route: (network: TradeAnalysisRecord["network"]) => string;
  executionEnabled: boolean;
  autonomousEnabled: boolean;
  /** Testnet demo only (ENABLE_DEMO_REVIEW_OVERRIDE): a REVIEW verdict and unready stress evidence do not block. */
  demoReviewOverride?: boolean;
  save: (state: Continuation) => Promise<void>;
  progress: ProgressReporter;
  now?: () => number;
  /** Waits between HCS decision re-checks; injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/** Re-checks of a submitted decision while the mirror indexes it. Repeating publish never re-sends a live attempt. */
const AUDIT_CHECKS = 4, AUDIT_RECHECK_MS = 5_000;

export const DEMO_OVERRIDE_NOTE = "TESTNET DEMO OVERRIDE: the owner executed although deterministic policy said REVIEW.";
export const DEMO_OVERRIDE_VERSION_SUFFIX = "+testnet-demo-override";

/** Human consent resumes a deterministic graph. The LLM never receives a signing tool. */
export async function runApprovalGraph(record: TradeAnalysisRecord, deps: ApprovalDependencies): Promise<Continuation> {
  const result = record.result, review = record.review;
  if (!result || !review || sha256Hex(canonicalizeJson(result)) !== review.resultDigest) throw new Error("Reviewed result binding mismatch");
  const now = deps.now ?? Date.now;
  const iso = () => new Date(now()).toISOString();
  const persist = async (state: Continuation) => { const parsed = ContinuationSchema.parse(state); await deps.save(parsed); return parsed; };
  const State = Annotation.Root({ outcome: Annotation<Continuation>(), reasons: Annotation<string[]>(), decision: Annotation<PolicyDecision>() });
  const graph = new StateGraph(State)
    .addNode("authorize", async () => {
      const reasons: string[] = [];
      const { analysis, trade } = result;
      if (review.decision === "DECLINE") reasons.push("Owner declined this decision.");
      if (!review.authorizeExecution) reasons.push("The owner approved review only; no swap was requested.");
      if (!deps.executionEnabled || record.network === "hedera-testnet" && !deps.autonomousEnabled) reasons.push("The configured testnet execution lane is disabled.");
      // REVIEW (never REJECT) means no critical violation was found. Only then may the testnet demo
      // override set aside the risk verdict; every identity, proof, quote, consent and guard check stays.
      const override = deps.demoReviewOverride === true && analysis.policy.analysisRecommendation === "REVIEW" && review.decision === "APPROVE";
      const overridden: string[] = [];
      if (analysis.policy.analysisRecommendation !== "LOW_RISK") (override ? overridden : reasons).push(...(analysis.policy.reasons?.length ? analysis.policy.reasons : ["Deterministic policy requires review or rejection."]));
      if (trade.economicDecision !== "PASS" && trade.economicDecision !== "NOT_APPLICABLE") reasons.push(...trade.economicReasons);
      if (!analysis.stressResults?.validation?.decisionReady) (override ? overridden : reasons).push("Required stress evidence or measured limits did not pass.");
      const roles = ["market", "security", "liquidity", "redteam", "simulation", "decision"] as const;
      if (trade.roster.length !== 6 || new Set(trade.roster.map(agent => agent.role)).size !== 6 || new Set(trade.roster.map(agent => agent.signingAddress.toLowerCase())).size !== 6) reasons.push("Six distinct role-isolated ENS identities are required.");
      for (const role of roles) {
        const identity = analysis.reportIdentities?.[role];
        let matchesFindings = false;
        if (identity?.status === "VERIFIED") {
          try {
            const envelope = identity.signedReport, report = envelope.report;
            const summary = JSON.parse(report.summary) as { findings?: unknown };
            const projected = AnalysisResultSchema.shape.marketReport.parse(summary.findings);
            const roster = trade.roster.find(agent => agent.role === role);
            matchesFindings = report.role === role && report.investigationId === record.investigationId && report.provenance === "LIVE" &&
              roster?.provenance === "LIVE" && roster.signingAddress.toLowerCase() === report.identitySnapshot.signingAddress.toLowerCase() &&
              roster.ensName === report.identitySnapshot.ensName && roster.version === report.identitySnapshot.version &&
              canonicalizeJson(JSON.parse(JSON.stringify(projected))) === canonicalizeJson(analysis[`${role}Report`]);
          } catch { /* A signature over different findings cannot approve this output. */ }
        }
        if (!matchesFindings || identity?.status !== "VERIFIED" || !await deps.ens.verifySignature(identity.signedReport, identity.signedReport.report.identitySnapshot).catch(() => false)) reasons.push(`${role} report identity/signature is not verified.`);
      }
      if (!await deps.verifyForecast(record)) reasons.push("The original signed forecast and live commitment have not been verified.");
      if (trade.quoteResult.status !== "AVAILABLE") reasons.push("No verified execution quote is available.");
      else if (Date.parse(trade.quoteResult.quote.expiresAt) <= now()) reasons.push("The reviewed quote has expired; run a fresh investigation before approving its replacement terms.");
      const reportHash = review.resultDigest;
      const overrideApplied = overridden.length > 0 && reasons.length === 0;
      const notes = overridden.length ? [`${DEMO_OVERRIDE_NOTE}${overrideApplied ? "" : " Not applied: other checks failed."}`, ...overridden.map(reason => `Overridden: ${reason}`)] : [];
      const decision = record.continuation?.decision ?? PolicyDecisionSchema.parse({ investigationId: record.investigationId, reportHash,
        policyVersion: `${analysis.policy.policyVersion ?? "analysis-policy/2.3.0"}${overrideApplied ? DEMO_OVERRIDE_VERSION_SUFFIX : ""}`,
        decision: analysis.policy.analysisRecommendation === "REJECT" || review.decision === "DECLINE" ? "REJECT" : reasons.length || (overridden.length && !overrideApplied) ? "REVIEW" : "APPROVE",
        weightedRiskScore: analysis.policy.score === undefined ? null : Math.round(analysis.policy.score), reasons: [...new Set([...reasons, ...notes])],
        ...(trade.quoteResult.status === "AVAILABLE" ? { quoteId: trade.quoteResult.quote.quoteId, approvedMaxAmountIn: trade.request.amountIn, approvedMinOut: trade.quoteResult.quote.minOut, approvedSlippageBps: trade.request.slippageBps } : {}),
        createdAt: iso(), provenance: "LIVE" });
      return { decision, reasons: [...new Set(reasons)], outcome: await persist({ ...record.continuation, status: "RUNNING", updatedAt: iso(), reasons: [...new Set([...reasons, ...notes])], decision }) };
    })
    .addNode("audit", async state => {
      if (!review.authorizeAudit) {
        await deps.progress("audit", { status: "NOT_REQUESTED", updatedAt: iso(), detail: "The owner did not authorize a paid HCS decision message." });
        return {};
      }
      await deps.progress("audit", { status: "RUNNING", updatedAt: iso(), detail: "Publishing the exact final policy decision through the HCS outbox." });
      try {
        const sleep = deps.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)));
        let receipt = state.outcome.auditReceipt;
        for (let check = 1; !receipt; check++) {
          try { receipt = await deps.web3.recordDecision(state.decision); }
          catch (error) { if (check >= AUDIT_CHECKS) throw error; await sleep(AUDIT_RECHECK_MS); }
        }
        if (receipt.provenance !== "LIVE" || receipt.state !== "VERIFIED" || receipt.eventType !== "DECISION_FINALIZED" || receipt.eventId !== `decision-finalized:${record.investigationId}`) throw new Error("Unverified decision receipt");
        await deps.progress("audit", { status: "SUCCEEDED", updatedAt: iso(), detail: `Decision verified on topic ${receipt.topicId}, sequence ${receipt.sequenceNumber}.` });
        return { outcome: await persist({ ...state.outcome, auditReceipt: receipt, updatedAt: iso() }) };
      } catch {
        await deps.progress("audit", { status: "WAITING", updatedAt: iso(), detail: "HCS submission or mirror verification is pending. Retry reconciliation using the saved event; do not replace it." });
        return { reasons: [...state.reasons, "Verified HCS decision receipt is unavailable."], outcome: await persist({ ...state.outcome, status: "UNKNOWN", updatedAt: iso(), reasons: [...state.reasons, "Verified HCS decision receipt is unavailable."] }) };
      }
    })
    .addNode("execute", async state => {
      if (review.decision === "DECLINE" || !review.authorizeExecution) {
        const outcome = await persist({ ...state.outcome, status: review.decision === "DECLINE" ? "DECLINED" : "REVIEWED", updatedAt: iso() });
        await deps.progress("execution", { status: "NOT_REQUESTED", updatedAt: iso(), detail: "No swap requested. Independent committed-prediction evaluation continues." });
        return { outcome };
      }
      const reasons = [...state.reasons];
      if (!state.outcome.auditReceipt) reasons.push("Execution requires a verified final decision audit.");
      if (state.decision.decision !== "APPROVE") reasons.push("Deterministic policy did not approve execution.");
      if (reasons.length) {
        await deps.progress("execution", { status: "WAITING", updatedAt: iso(), detail: "Execution withheld by measured policy, proof, consent or quote checks. Read the exact reasons below." });
        return { outcome: await persist({ ...state.outcome, status: "INELIGIBLE", updatedAt: iso(), reasons: [...new Set([...reasons, ...state.decision.reasons])] }) };
      }
      const quoteResult = result.trade.quoteResult;
      if (quoteResult.status !== "AVAILABLE" || !state.outcome.auditReceipt) throw new Error("Execution prerequisites unavailable");
      const quote = quoteResult.quote;
      const intent = state.outcome.intent ?? ApprovedTradeIntentSchema.parse({ intentId: sha256Hex(`intent:${record.investigationId}:${review.resultDigest}`), investigationId: record.investigationId,
        decisionHash: sha256Hex(canonicalizeJson(state.decision)), reportHash: review.resultDigest, auditProofRef: state.outcome.auditReceipt.eventId,
        policyVersion: state.decision.policyVersion, actor: quote.actor, network: quote.network, chainId: quote.network === "ethereum-sepolia" ? 11155111 : 296,
        tokenIn: quote.tokenIn, tokenOut: quote.tokenOut, amountIn: quote.amountIn, minOut: quote.minOut, slippageBps: result.trade.request.slippageBps,
        recipient: quote.actor, allowlistedRouter: deps.route(quote.network), quoteId: quote.quoteId, quoteDigest: quote.routeDigest, expiresAt: quote.expiresAt,
        executionMode: result.trade.request.executionMode, provenance: "LIVE" });
      // The intent is persisted BEFORE any builder/signer. A repeat reuses its original ID and terms.
      const reserved = await persist({ ...state.outcome, intent, updatedAt: iso() });
      await deps.progress("execution", { status: "RUNNING", updatedAt: iso(), detail: "Validating the stored intent against every transaction guard." });
      try {
        if (intent.network === "ethereum-sepolia") return { outcome: await persist({ ...reserved, status: "PREPARED", transactions: await deps.prepareUserSwap(intent, record.userAddress), updatedAt: iso() }) };
        const receipt = await deps.web3.executeAgentSwap(intent);
        const outcome = await persist({ ...reserved, status: receipt.status === "CONFIRMED" && receipt.verified ? "CONFIRMED" : receipt.status === "UNKNOWN" ? "UNKNOWN" : "FAILED", receipt, updatedAt: iso() });
        await deps.progress("execution", { status: outcome.status === "CONFIRMED" ? "SUCCEEDED" : outcome.status === "UNKNOWN" ? "WAITING" : "FAILED", updatedAt: iso(), detail: `Guarded execution receipt: ${receipt.status}.` });
        return { outcome };
      } catch {
        await deps.progress("execution", { status: "WAITING", updatedAt: iso(), detail: "Preparation/submission is unavailable or uncertain; reconcile the stored intent instead of issuing a replacement swap." });
        return { outcome: await persist({ ...reserved, status: "UNKNOWN", updatedAt: iso(), reasons: ["Execution adapter rejected the action or its submission outcome is uncertain. Reconcile this original intent."] }) };
      }
    })
    .addEdge(START, "authorize").addEdge("authorize", "audit").addEdge("audit", "execute").addEdge("execute", END).compile();
  const state = await graph.invoke({}, { recursionLimit: 8 });
  return state.outcome;
}
