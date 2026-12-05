"use client";

import { useConnection } from "wagmi";
import { connectionChain } from "@/lib/wagmi";
import { Icon } from "./Icon";

export function HistoryWorkspace() {
  const { isConnected, chainId } = useConnection();
  const walletReady = isConnected && chainId === connectionChain.id;

  return (
    <>
      <section className="panel history-panel" aria-labelledby="history-title">
        <div className="table-heading"><div><h2 id="history-title">Investigation history</h2><p>Decisions, execution receipts and forecast evaluations.</p></div><span className="subtle-badge"><Icon name="lock" size={13} />Private to your wallet</span></div>
        <div className="history-toolbar"><span>All investigations</span><div className="history-search"><Icon name="search" size={16} /><input aria-label="Search history" placeholder="Search investigations" disabled /></div></div>
        <div className="history-empty">
          <span className="empty-icon"><Icon name="lock" size={28} /></span><h2>Sign in to view your history</h2>
          <p>{walletReady ? "Your wallet is connected on Hedera Testnet. Signed login and the private history service are not available yet." : "Connect MetaMask on Hedera Testnet first. Signed login and the private history service are not available yet."}</p>
          <span className="subtle-badge">Signed login required</span>
        </div>
        <div className="review-note"><Icon name="shield" size={15} />History is loaded only for an authenticated wallet owner.</div>
      </section>
      <div className="history-explainer"><span className="panel-symbol"><Icon name="clock" /></span><div><h2>A forecast has its own timeline.</h2><p>Committed predictions are revealed and evaluated after their deadline, even when the associated trade is rejected, cancelled or fails. Their audit evidence stays with the investigation.</p></div></div>
    </>
  );
}
