"use client";
import { useState } from "react";
import { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { SignPreparedSwap } from "./SignPreparedSwap";
import styles from "./ReviewPanel.module.css";

type State = z.infer<typeof TradeAnalysisStatusSchema>;
type Decision = "APPROVE" | "DECLINE";

const reviewErrors: Record<number, string> = {
  400: "The review was rejected as malformed. Reload the result and try again.",
  401: "Your signed session expired. Sign in again before reviewing.",
  403: "This review must be sent from the application origin.",
  404: "Investigation not found for this wallet.",
  409: "This result changed or already has a review. Reload to see its current state.",
  429: "Review rate limit reached. Wait a minute and retry.",
};

/** Continuation states that the approval workflow is still working on. */
export function continuationInProgress(state: Pick<State, "continuation">): boolean {
  return state.continuation?.status === "QUEUED" || state.continuation?.status === "RUNNING";
}

const continuationLabels: Record<NonNullable<State["continuation"]>["status"], string> = {
  QUEUED: "Waiting for checks",
  RUNNING: "Checking your decision",
  DECLINED: "Trade declined",
  REVIEWED: "Review complete",
  INELIGIBLE: "Trade cannot proceed",
  PREPARED: "Test swap prepared",
  CONFIRMED: "Trade confirmed",
  FAILED: "Trade could not be completed",
  UNKNOWN: "Trade status is unclear",
};

function ContinuationStatus({ state }: { state: State }) {
  const continuation = state.continuation;
  if (!continuation) return <p role="status">Review saved. Waiting for checks.</p>;
  const audit = continuation.auditReceipt;
  const receipt = continuation.receipt;
  const auditVerified = audit?.state === "VERIFIED" && audit.provenance === "LIVE" && audit.eventType === "DECISION_FINALIZED";
  return <div>
    <h3>{continuationLabels[continuation.status]}</h3>
    {continuationInProgress(state) && <p role="status">This page updates automatically.</p>}
    {auditVerified && <p>Decision recorded on Hedera. <a href={"https://hashscan.io/testnet/topic/" + audit.topicId} target="_blank" rel="noreferrer">View decision on HashScan</a></p>}
    {continuation.reasons.length > 0 && <><h4>What affected the outcome</h4><ul>{continuation.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></>}
    <details>
      <summary>Technical details</summary>
      <p>Report digest <code className="trade-reference">{state.resultDigest}</code></p>
      {continuation.decision && <p>Policy decision: {continuation.decision.decision} (version {continuation.decision.policyVersion})</p>}
      {audit ? <p>Hedera audit: topic {audit.topicId}, sequence {audit.sequenceNumber}, state {audit.state}.</p> : <p>No verified Hedera decision receipt is recorded.</p>}
      {receipt && <p>Execution receipt: {receipt.status}{receipt.verified ? " (verified)" : " (not verified)"} <code className="trade-reference">{receipt.transactionRef}</code></p>}
    </details>
  </div>;
}

/**
 * Owner review of one exact saved result. The server re-checks the digest, session and origin,
 * stores the review once, and runs the approval workflow. Nothing here authorizes execution:
 * the policy, HCS proof and transaction guards decide on the server.
 */
export function ReviewPanel({ state, onChanged }: { state: State; onChanged?: () => void }) {
  const [authorizeAudit, setAuthorizeAudit] = useState(false);
  const [authorizeExecution, setAuthorizeExecution] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (state.status !== "COMPLETED" || !state.result || !state.resultDigest) return null;

  if (state.review) {
    const review = state.review;
    return <section className="panel demo-detail" aria-label="Your review">
      <h2>Your review</h2>
      <p>You {review.decision === "APPROVE" ? "approved" : "declined"} this review on <time dateTime={review.reviewedAt}>{new Date(review.reviewedAt).toLocaleString()}</time>.</p>
      <p>Hedera record: {review.authorizeAudit ? "Allowed" : "Not allowed"}. Test swap: {review.authorizeExecution ? "Allowed if checks pass" : "Not allowed"}.</p>
      <ContinuationStatus state={state} />
      {state.continuation?.status === "QUEUED" && (
        <>
          <button type="button" className="button button-secondary" disabled={pending} onClick={() => void submit(review.decision)}>
            {pending ? "Retrying checks..." : "Retry checks"}
          </button>
          {message && <p role="status">{message}</p>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
      <SignPreparedSwap state={state} onChanged={onChanged} />
    </section>;
  }

  async function submit(decision: Decision) {
    setPending(true); setError(null); setMessage(null);
    const savedReview = state.review;
    try {
      const response = await fetch(`/api/investigations/${state.investigationId}/review`, {
        method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(savedReview ? {
          resultDigest: savedReview.resultDigest,
          decision: savedReview.decision,
          authorizeAudit: savedReview.authorizeAudit,
          authorizeExecution: savedReview.authorizeExecution,
        } : {
          resultDigest: state.resultDigest,
          decision,
          authorizeAudit,
          authorizeExecution: decision === "APPROVE" && authorizeExecution,
        }),
      });
      if (response.status === 202) {
        const body = await response.json().catch(() => ({})) as { queued?: boolean };
        setMessage(body.queued === false ? "Review saved. Checks have not started." : "Review saved. Checks are underway.");
        onChanged?.();
        return;
      }
      throw new Error(reviewErrors[response.status] ?? (savedReview ? "Checks could not be restarted. Try again." : "Review could not be saved. No execution was authorized."));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : (savedReview ? "Checks could not be restarted. Try again." : "Review could not be saved. No execution was authorized."));
    } finally { setPending(false); }
  }

  return <section className="panel demo-detail" aria-label="Review trade">
    <h2>Review this trade</h2>
    <p>Choose what AURA can do with this result. A test swap can proceed only if you allow it and all checks pass.</p>
    <fieldset className={styles.options}>
      <legend>Permissions</legend>
      <label><input type="checkbox" checked={authorizeAudit} disabled={pending} onChange={event => setAuthorizeAudit(event.target.checked)} /> Allow a decision record on Hedera Testnet (network fee applies).</label>
      <label><input type="checkbox" checked={authorizeExecution} disabled={pending} onChange={event => setAuthorizeExecution(event.target.checked)} /> Allow this test swap if all checks pass.</label>
    </fieldset>
    {authorizeExecution && !authorizeAudit && <p role="note">To allow a swap, also allow the Hedera decision record.</p>}
    <div className={styles.actions}>
      <button type="button" className="button button-primary" disabled={pending} onClick={() => void submit("APPROVE")}>{pending ? "Saving review..." : "Approve review"}</button>
      <button type="button" className="button button-secondary" disabled={pending} onClick={() => void submit("DECLINE")}>Decline trade</button>
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    <details>
      <summary>Technical details</summary>
      <p>Report digest <code className="trade-reference">{state.resultDigest}</code></p>
    </details>
  </section>;
}
