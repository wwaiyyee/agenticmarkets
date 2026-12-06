"use client";

import { useWalletSession } from "@/lib/wallet-session";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { HistoryPageSchema, type InvestigationSummary } from "@/lib/history-schema";
import { Icon } from "./Icon";
import Link from "next/link";
import styles from "./HistoryWorkspace.module.css";

const analysisLabels: Record<InvestigationSummary["investigationState"], string> = {
  CREATED: "Queued", DISCOVERING: "Finding sources", INVESTIGATING: "Analyzing",
  COMMITTING: "Recording forecast", REVIEWING: "Reviewing", SIMULATING: "Testing scenarios",
  DECIDING: "Preparing decision", COMPLETED: "Analysis complete", ERROR: "Analysis failed",
};

const tradeLabels: Record<InvestigationSummary["executionState"], string> = {
  NOT_REQUESTED: "Not requested", ELIGIBLE: "Eligible", PREPARED: "Ready to submit",
  SUBMITTED: "Submitted", CONFIRMED: "Confirmed", BLOCKED: "Blocked", EXPIRED: "Expired",
  FAILED: "Failed", UNKNOWN: "Status unknown",
};

const forecastLabels: Record<InvestigationSummary["predictionState"], string> = {
  PRIVATE_PENDING: "Awaiting commitment", COMMIT_SUBMITTED: "Commitment submitted",
  COMMITTED: "Awaiting outcome", EVALUATION_DUE: "Evaluation due", REVEALED: "Revealed",
  EVALUATED: "Evaluated", EXPIRED_UNREVEALED: "Expired before reveal",
  INVALID: "Invalid", OUTCOME_UNAVAILABLE: "Outcome unavailable",
};

function PrivateHistory({ address }: { address: string }) {
  const queryClient = useQueryClient();
  const history = useInfiniteQuery({
    queryKey: ["investigation-history", address.toLowerCase()],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "20" });
      if (pageParam) params.set("cursor", pageParam);
      const response = await fetch(`/api/investigations?${params}`, { credentials: "same-origin", cache: "no-store" });
      if (response.status === 401) {
        await queryClient.invalidateQueries({ queryKey: ["wallet-session"] });
        throw new Error("Signed login required.");
      }
      if (!response.ok) throw new Error("History service unavailable.");
      return HistoryPageSchema.parse(await response.json());
    },
    getNextPageParam: page => page.nextCursor ?? undefined,
    retry: false, gcTime: 0,
  });
  const items = history.data?.pages.flatMap(page => page.items) ?? [];
  if (history.isPending) return <div className="history-empty" role="status">Loading your investigations…</div>;
  if (history.isError && items.length === 0) return <div className="history-empty"><h2>History service unavailable</h2><p role="alert">Try again to load your reports.</p><button type="button" className="button button-secondary" onClick={() => void history.refetch()}>Try again</button></div>;
  if (items.length === 0) return <div className="history-empty"><h2>No investigations yet</h2><p>Start a trade check to save your first report.</p><Link className="button button-primary" href="/">Check a trade</Link></div>;
  return <>
    <ul className={styles.reportList} aria-label="Your investigations">
      {items.map(item => {
        const network = item.network === "hedera-testnet" ? "Hedera Testnet" : "Ethereum Sepolia";
        const created = new Date(item.createdAt).toLocaleString();
        return <li key={item.investigationId} className={styles.report}>
        <div className={styles.summary}>
          <strong>{analysisLabels[item.investigationState]}</strong>
          <span>{network}</span>
          <time dateTime={item.createdAt}>{created}</time>
        </div>
        <dl className={styles.statuses}>
          <div><dt>Trade</dt><dd>{tradeLabels[item.executionState]}</dd></div>
          <div><dt>Forecast</dt><dd>{forecastLabels[item.predictionState]}</dd></div>
        </dl>
        <Link className="button button-secondary" href={"/investigations/" + encodeURIComponent(item.investigationId)}
          aria-label={"Open report from " + created + " on " + network}>Open report</Link>
      </li>;
      })}
    </ul>
    {history.hasNextPage && <div className="history-pagination">
      {history.isFetchNextPageError && <p role="alert">More reports could not be loaded.</p>}
      <button type="button" className="button button-secondary" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
        {history.isFetchingNextPage ? "Loading..." : history.isFetchNextPageError ? "Retry loading more" : "Load more"}
      </button>
    </div>}
  </>;
}

export function HistoryWorkspace() {
  const session = useWalletSession();

  return (
    <>
      <section className="panel history-panel" aria-labelledby="history-title">
        <div className="table-heading"><div><h2 id="history-title">Saved reports</h2></div><span className="subtle-badge"><Icon name="lock" size={13} />Private to your wallet</span></div>
        {session.authenticated && session.address ? <>
          <div className="history-session"><span>Signed in with your wallet</span><button type="button" className="button button-secondary" disabled={session.pending} onClick={session.signOut}>Sign out</button></div>
          <PrivateHistory address={session.address} />
          {session.error && <p className="history-session" role="alert">{session.error}</p>}
        </> : <div className="history-empty">
          <span className="empty-icon"><Icon name="lock" size={28} /></span>
          <h2>Sign in to see your reports</h2>
          <p>{session.walletReady ? "Confirm the sign-in message in your wallet. This only signs you in." : "Connect MetaMask on Hedera Testnet or Sepolia, then sign in."}</p>
          {session.checking ? <span role="status">Checking signed session…</span> :
            <button type="button" className="button button-primary" disabled={!session.walletReady || session.pending} onClick={session.signIn}>{session.pending ? "Waiting for sign-in…" : "Sign in with wallet"}</button>}
          {session.error && <p role="alert">{session.error}</p>}
        </div>}
      </section>
    </>
  );
}
