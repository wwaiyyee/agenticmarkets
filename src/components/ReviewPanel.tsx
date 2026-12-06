"use client";
import { useRef, useState } from "react";
import { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { countdown, formatAmount, hashscanTx, quoteDeadline } from "@/lib/run-view";
import { payFee, swapFee, useFeeSchedule, walletErrorMessage } from "@/lib/fee-payment";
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
  if (!continuation) return <p role="status">Review saved. Waiting for the approval workflow to start.</p>;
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
  const fees = useFeeSchedule();
  // At most one swap-fee payment per result: a retry after a failed save reuses it.
  const paidFee = useRef<`0x${string}` | null>(null);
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
    return <section className="panel demo-detail" aria-label="Owner review">
      <h2>Your review</h2>
      <p>{review.decision === "APPROVE" ? "Approved" : "Declined"} at {review.reviewedAt}. HCS audit consent: {review.authorizeAudit ? "yes" : "no"}. Execution consent: {review.authorizeExecution ? "yes" : "no"}.</p>
      <ContinuationStatus state={state} />
      <SignPreparedSwap state={state} onChanged={onChanged} />
    </section>;
  }

  async function submit(decision: Decision, consent = { audit: authorizeAudit, execution: authorizeExecution }, feeTx?: string) {
    setPending(true); setError(null); setMessage(null);
    try {
      const response = await fetch(`/api/investigations/${state.investigationId}/review`, {
        method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resultDigest: state.resultDigest, decision, authorizeAudit: consent.audit, authorizeExecution: decision === "APPROVE" && consent.execution, ...(feeTx ? { feeTx } : {}) }),
      });
      if (response.status === 402) throw new Error(`${(await response.json().catch(() => ({})) as { error?: string }).error ?? "The swap fee could not be verified."} Approve again to reuse the same payment.`);
      if (response.status === 202) {
        const body = await response.json().catch(() => ({})) as { queued?: boolean };
        setMessage(body.queued === false ? "Review saved, but the workflow could not be queued yet. Submitting the same review again retries it." : "Review saved. The approval workflow is running.");
        onChanged?.();
        return;
      }
      throw new Error(reviewErrors[response.status] ?? "Review could not be saved. No execution was authorized.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Review could not be saved. No execution was authorized.");
    } finally { setPending(false); }
  }

  // One click is the consent: the button names both actions it allows. The server still checks policy, proofs, caps and guards.
  const deadline = quoteDeadline(state), left = deadline === undefined ? undefined : deadline - now;
  // An expired quote can never pass the server's checks, so do not offer an approval that would only be skipped.
  if (compact && left !== undefined && left <= 0) return null;
  const request = state.result.trade?.request;
  const fee = fees.enabled && request?.network === "hedera-testnet" ? swapFee(request.amountIn, fees.swapFeeBps) : null;
  async function approveAndSwap() {
    let feeTx: string | undefined;
    if (fees.enabled && fee !== null) {
      // Do not take a fee for a quote the server will refuse as expired.
      if (left !== undefined && left < 20_000) { setError("The quote expires in under 20 seconds. Run again for a fresh quote before paying."); return; }
      setPending(true); setError(null); setMessage(`Confirm the ${formatAmount(fee.toString(), "HBAR", 8)} swap fee in your wallet…`);
      try { feeTx = paidFee.current ?? await payFee(fees, fee); paidFee.current = feeTx as `0x${string}`; }
      catch (cause) { setPending(false); setMessage(null); setError(walletErrorMessage(cause)); return; }
      setMessage("Verifying your payment on Hedera…");
    }
    await submit("APPROVE", { audit: true, execution: true }, feeTx);
  }
  if (compact) return <form className="review-compact review-form" aria-label="Owner review" onSubmit={event => event.preventDefault()}>
    {fee !== null && fees.enabled
      ? <p className="review-consent">Approving asks your wallet to pay AURA&apos;s {fees.swapFeeBps / 100}% swap fee ({formatAmount(fee.toString(), "HBAR", 8)}), then records the final decision on Hedera Consensus Service and runs the guarded swap for exactly these terms, only if every safety check passes. On testnet the fee is not refunded if a later check stops the swap.</p>
      : <p className="review-consent">Approving records the final decision on Hedera Consensus Service (a small testnet fee) and runs the guarded swap for exactly these terms, only if every safety check passes. AURA adds no fee to the swap.</p>}
    <div className="review-actions">
      <button type="button" className="button button-primary" disabled={pending} onClick={() => void approveAndSwap()}>{pending ? "Working…" : fee !== null ? "Pay fee & approve swap" : "Approve & swap"}</button>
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
  </section>;
}
