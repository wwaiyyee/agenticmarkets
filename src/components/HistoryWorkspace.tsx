"use client";

import { useWalletSession } from "@/lib/wallet-session";
import { Icon } from "./Icon";

export function HistoryWorkspace() {
  const session = useWalletSession();

  return (
    <>
      <section className="panel history-panel" aria-labelledby="history-title">
        <div className="table-heading"><div><h2 id="history-title">Investigation history</h2><p>Decisions, execution receipts and forecast evaluations.</p></div><span className="subtle-badge"><Icon name="lock" size={13} />Private to your wallet</span></div>
        <div className="history-toolbar"><span>All investigations</span><div className="history-search"><Icon name="search" size={16} /><input aria-label="Search history" placeholder="Search investigations" disabled /></div></div>
        <div className="history-empty">
          <span className="empty-icon"><Icon name="lock" size={28} /></span>
          <h2>{session.authenticated ? "History service unavailable" : "Sign in to view your history"}</h2>
          <p>{session.authenticated ? "You are signed in. Investigation history will become available when the live investigation storage is connected." : session.walletReady ? "Sign a login message to authenticate this wallet. Signing in does not authorize a trade." : "Connect a wallet on Hedera Testnet first. Private history requires signed login."}</p>
          {session.checking ? <span role="status">Checking signed session…</span> : session.authenticated ?
            <button type="button" className="button button-secondary" disabled={session.pending} onClick={session.signOut}>Sign out</button> :
            <button type="button" className="button button-primary" disabled={!session.walletReady || session.pending} onClick={session.signIn}>{session.pending ? "Waiting for sign-in…" : "Sign in with wallet"}</button>}
          {session.error && <p role="alert">{session.error}</p>}
        </div>
        <div className="review-note"><Icon name="shield" size={15} />History is loaded only for an authenticated wallet owner.</div>
      </section>
      <div className="history-explainer"><span className="panel-symbol"><Icon name="clock" /></span><div><h2>A forecast has its own timeline.</h2><p>Committed predictions are revealed and evaluated after their deadline, even when the associated trade is rejected, cancelled or fails. Their audit evidence stays with the investigation.</p></div></div>
    </>
  );
}
