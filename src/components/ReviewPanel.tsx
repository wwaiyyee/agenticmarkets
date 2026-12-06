"use client";
import { useState } from "react";
import { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { countdown, hashscanTx, quoteDeadline } from "@/lib/run-view";
import { SignPreparedSwap } from "./SignPreparedSwap";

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

function ContinuationStatus({ state }: { state: State }) {
  const continuation = state.continuation;
  if (!continuation) return <p role="status">Review saved. Waiting for checks.</p>;
  const audit = continuation.auditReceipt;
  return <div>
    <h3>Approval workflow: {continuation.status}</h3>
    {continuationInProgress(state) && <p role="status">The server is checking policy, proofs and guards. This page refreshes automatically.</p>}
    {continuation.decision && <p>Final policy decision: <strong>{continuation.decision.decision}</strong> (policy {continuation.decision.policyVersion})</p>}
    {audit ? <p>Decision anchored on HCS: topic <a href={`https://hashscan.io/testnet/topic/${audit.topicId}`} target="_blank" rel="noreferrer">{audit.topicId}</a>, sequence {audit.sequenceNumber}, state {audit.state} (<a href={hashscanTx("hedera-testnet", audit.transactionId)} target="_blank" rel="noopener noreferrer">transaction</a>).</p>
      : <p>No verified HCS decision receipt is recorded.</p>}
    {continuation.receipt && <p>Execution receipt: {continuation.receipt.status}{continuation.receipt.verified ? " (verified)" : " (not verified)"} · <a href={hashscanTx(continuation.receipt.network, continuation.receipt.transactionRef)} target="_blank" rel="noopener noreferrer">{continuation.receipt.transactionRef}</a></p>}
    {continuation.reasons.length > 0 && <><h4>Reasons</h4><ul>{continuation.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></>}
  </div>;
}

/**
 * Owner review of one exact saved result. The server re-checks the digest, session and origin,
 * stores the review once, and runs the approval workflow. Nothing here authorizes execution:
 * the policy, HCS proof and transaction guards decide on the server.
 */
export function ReviewPanel({ state, onChanged, compact = false, now = Date.now() }: { state: State; onChanged?: () => void; compact?: boolean; now?: number }) {
  const [authorizeAudit, setAuthorizeAudit] = useState(false);
  const [authorizeExecution, setAuthorizeExecution] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (state.status !== "COMPLETED" || !state.result || !state.resultDigest) return null;

  if (state.review && compact) {
    // The live status card already shows the outcome; keep the full workflow record one click away.
    return <div className="review-compact">
      <SignPreparedSwap state={state} onChanged={onChanged} />
      {state.continuation && <details className="review-details"><summary>Approval details</summary><ContinuationStatus state={state} /></details>}
    </div>;
  }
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

  async function submit(decision: Decision, consent = { audit: authorizeAudit, execution: authorizeExecution }) {
    setPending(true); setError(null); setMessage(null);
    const savedReview = state.review;
    try {
      const response = await fetch(`/api/investigations/${state.investigationId}/review`, {
        method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resultDigest: state.resultDigest, decision, authorizeAudit: consent.audit, authorizeExecution: decision === "APPROVE" && consent.execution }),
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

  // One click is the consent: the button names both actions it allows. The server still checks policy, proofs, caps and guards.
  const deadline = quoteDeadline(state), left = deadline === undefined ? undefined : deadline - now;
  // An expired quote can never pass the server's checks, so do not offer an approval that would only be skipped.
  if (compact && left !== undefined && left <= 0) return null;
  if (compact) return <form className="review-compact review-form" aria-label="Owner review" onSubmit={event => event.preventDefault()}>
    <p className="review-consent">Approving records the final decision on Hedera Consensus Service (a small testnet fee) and runs the guarded swap for exactly these terms, only if every safety check passes. AURA adds no fee to the swap.</p>
    <div className="review-actions">
      <button type="button" className="button button-primary" disabled={pending} onClick={() => void submit("APPROVE", { audit: true, execution: true })}>{pending ? "Saving…" : "Approve & swap"}</button>
      <button type="button" className="button button-secondary" disabled={pending} onClick={() => void submit("DECLINE", { audit: false, execution: false })}>Decline</button>
      {left !== undefined && <span className={`quote-timer${left < 30_000 ? " quote-timer-low" : ""}`} role="timer">Quote valid for {countdown(left)}</span>}
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;

  return <section className="panel demo-detail" aria-label="Owner review">
    <h2>Review this result</h2>
    <p>You are reviewing the saved result with digest <span className="trade-reference">{state.resultDigest}</span>. Approving does not execute a swap by itself: the server still requires an APPROVE policy decision, a verified HCS decision receipt, a fresh quote and every transaction guard.</p>
    <label><input type="checkbox" checked={authorizeAudit} disabled={pending} onChange={event => setAuthorizeAudit(event.target.checked)} /> Record the final decision on Hedera Consensus Service (a paid testnet HCS message).</label>
    <label><input type="checkbox" checked={authorizeExecution} disabled={pending} onChange={event => setAuthorizeExecution(event.target.checked)} /> Allow the guarded swap for these exact terms if every check passes.</label>
    {authorizeExecution && !authorizeAudit && <p role="note">Execution needs a verified HCS decision receipt, so it stays blocked unless you also allow the HCS audit.</p>}
    <div>
      <button type="button" className="button button-primary" disabled={pending} onClick={() => void submit("APPROVE")}>{pending ? "Saving review…" : "Approve"}</button>{" "}
      <button type="button" className="button" disabled={pending} onClick={() => void submit("DECLINE")}>Decline</button>
    </div>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
    <details>
      <summary>Technical details</summary>
      <p>Report digest <code className="trade-reference">{state.resultDigest}</code></p>
    </details>
  </section>;
}
