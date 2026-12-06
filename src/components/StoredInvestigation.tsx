"use client";
import { useQuery } from "@tanstack/react-query";
import { useWalletSession } from "@/lib/wallet-session";
import { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { StoredTradeView } from "./StoredTradeView";
import { continuationInProgress } from "./ReviewPanel";
function OwnedResult({ id, owner }: { id: string; owner: string }) {
  const query = useQuery({ queryKey: ["owned-investigation", owner, id], retry: false, gcTime: 0,
    queryFn: async () => {
      const response = await fetch(`/api/investigations/${id}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 404 ? "Investigation unavailable for your wallet." : "Result unavailable. Check your signed session and retry.");
      return TradeAnalysisStatusSchema.parse(await response.json());
    }, refetchInterval: query => query.state.data && (query.state.data.status === "RUNNING" || continuationInProgress(query.state.data)) ? 2000 : false,
  });
  if (query.isPending) return <p role="status">Loading your investigation…</p>;
  if (query.isError) return <p role="alert">{query.error.message}</p>;
  return <StoredTradeView state={query.data} onChanged={() => void query.refetch()} />;
}
export function StoredInvestigation({ id }: { id: string }) {
  const session = useWalletSession();
  return session.authenticated && session.address ? <OwnedResult key={session.address} id={id} owner={session.address} /> : <section className="panel demo-detail"><h2>Private investigation</h2><p>Connect the owner wallet on Hedera Testnet and sign in to view this result.</p><button className="button button-primary" disabled={!session.walletReady || session.pending || session.checking} onClick={session.signIn}>Sign in with wallet</button>{session.error && <p role="alert">{session.error}</p>}</section>;
}
