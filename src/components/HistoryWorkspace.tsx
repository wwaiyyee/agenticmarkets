"use client";

import { useWalletSession } from "@/lib/wallet-session";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { HistoryPageSchema } from "@/lib/history-schema";
import { Icon } from "./Icon";
import Link from "next/link";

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
  if (history.isError) return <div className="history-empty"><h2>History service unavailable</h2><p role="alert">Your investigation history could not be loaded.</p><button type="button" className="button button-secondary" onClick={() => void history.refetch()}>Retry history</button></div>;
  if (items.length === 0) return <div className="history-empty"><h2>No investigations yet</h2><p>No investigations are stored for your authenticated wallet.</p></div>;
  return <>
    <div className="history-table-scroll"><table className="data-table" aria-label="Your investigations">
      <thead><tr><th>Investigation</th><th>Network</th><th>Analysis</th><th>Execution</th><th>Prediction</th><th>Created</th></tr></thead>
      <tbody>{items.map(item => <tr key={item.investigationId}>
        <th scope="row"><Link href={`/investigations/${encodeURIComponent(item.investigationId)}`}>{item.investigationId}</Link></th><td>{item.network === "hedera-testnet" ? "Hedera Testnet" : "Ethereum Sepolia"}</td>
        <td>{item.investigationState.replaceAll("_", " ")}</td><td>{item.executionState.replaceAll("_", " ")}</td><td>{item.predictionState.replaceAll("_", " ")}</td>
        <td><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></td>
      </tr>)}</tbody>
    </table></div>
    {history.hasNextPage && <div className="history-pagination"><button type="button" className="button button-secondary" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>{history.isFetchingNextPage ? "Loading…" : "Load more"}</button></div>}
  </>;
}

export function HistoryWorkspace() {
  const session = useWalletSession();

  return (
    <>
      <section className="panel history-panel" aria-labelledby="history-title">
        <div className="table-heading"><div><h2 id="history-title">Investigation history</h2><p>Decisions, execution receipts and forecast evaluations.</p></div><span className="subtle-badge"><Icon name="lock" size={13} />Private to your wallet</span></div>
        <div className="history-toolbar"><span>All investigations</span><div className="history-search"><Icon name="search" size={16} /><input aria-label="Search history" placeholder="Search investigations" disabled /></div></div>
        {session.authenticated && session.address ? <>
          <div className="history-session"><span>Signed in with your wallet</span><button type="button" className="button button-secondary" disabled={session.pending} onClick={session.signOut}>Sign out</button></div>
          <PrivateHistory address={session.address} />
          {session.error && <p className="history-session" role="alert">{session.error}</p>}
        </> : <div className="history-empty">
          <span className="empty-icon"><Icon name="lock" size={28} /></span>
          <h2>Sign in to view your history</h2>
          <p>{session.walletReady ? "Sign a login message to authenticate this wallet. Signing in does not authorize a trade." : "Connect MetaMask on Hedera Testnet or Sepolia first. Private history requires signed login."}</p>
          {session.checking ? <span role="status">Checking signed session…</span> :
            <button type="button" className="button button-primary" disabled={!session.walletReady || session.pending} onClick={session.signIn}>{session.pending ? "Waiting for sign-in…" : "Sign in with wallet"}</button>}
          {session.error && <p role="alert">{session.error}</p>}
        </div>}
        <div className="review-note"><Icon name="shield" size={15} />History is loaded only for an authenticated wallet owner.</div>
      </section>
      <div className="history-explainer"><span className="panel-symbol"><Icon name="clock" /></span><div><h2>A forecast has its own timeline.</h2><p>Committed predictions are revealed and evaluated after their deadline, even when the associated trade is rejected, cancelled or fails. Their audit evidence stays with the investigation.</p></div></div>
    </>
  );
}
