"use client";

import { useState } from "react";
import { useConnection } from "wagmi";
import { agentRoles } from "@/lib/agentRoles";
import { connectionChain } from "@/lib/wagmi";
import { Icon, type IconName } from "./Icon";

const reviewTabs = ["Agent review", "Evidence", "Audit trail"] as const;
type ReviewTab = (typeof reviewTabs)[number];
type Route = "user" | "agent";

function ReviewPanel() {
  const [tab, setTab] = useState<ReviewTab>("Agent review");
  const empty = {
    "Agent review": { icon: "search", title: "Your investigation starts here", detail: "Once a live investigation runs, specialist findings and their sources will appear here." },
    Evidence: { icon: "file", title: "No evidence collected", detail: "Provider sources, timestamps and identity checks will appear with a live investigation." },
    "Audit trail": { icon: "shield", title: "No audit records yet", detail: "Verified Hedera commitments, consensus timestamps and transaction references will appear here." },
  } satisfies Record<ReviewTab, { icon: IconName; title: string; detail: string }>;

  return (
    <section className="panel review-panel" aria-label="Investigation results">
      <div className="review-tabs" aria-label="Investigation views">
        {reviewTabs.map(item => <button type="button" key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}
      </div>
      <div className="review-empty" aria-live="polite">
        <span className="empty-icon"><Icon name={empty[tab].icon} size={28} /></span>
        <h2>{empty[tab].title}</h2><p>{empty[tab].detail}</p>
      </div>
      {tab === "Agent review" && <div className="review-agent-grid">
        {agentRoles.map(role => <div className="review-agent" key={role.id}><Icon name={role.icon} size={17} /><span>{role.name}</span><span className="waiting-label">Not started</span></div>)}
      </div>}
      <div className="review-note"><Icon name="shield" size={15} />A policy decision requires verified, current evidence.</div>
    </section>
  );
}

export function InvestigationWorkspace() {
  const { isConnected, chainId } = useConnection();
  const walletReady = isConnected && chainId === connectionChain.id;
  const [route, setRoute] = useState<Route>("user");
  const [draft, setDraft] = useState({ tokenIn: "", tokenOut: "", amount: "", slippage: "0.5" });
  const network = route === "user" ? "Ethereum Sepolia" : "Hedera Testnet";

  function selectRoute(next: Route) {
    setRoute(next);
    setDraft({ tokenIn: "", tokenOut: "", amount: "", slippage: "0.5" });
  }

  return (
    <>
      <div className="trade-workspace">
        <section className="panel trade-panel" aria-labelledby="trade-title">
          <div className="panel-heading"><span className="panel-symbol"><Icon name="swap" /></span><div><h2 id="trade-title">New investigation</h2><p>Start with the trade you want to review.</p></div></div>
          <form onSubmit={event => event.preventDefault()}>
            <fieldset className="route-fieldset"><legend>Execution route</legend><div className="route-switch">
              <button type="button" aria-pressed={route === "user"} onClick={() => selectRoute("user")}><Icon name="wallet" size={16} />User-signed</button>
              <button type="button" aria-pressed={route === "agent"} onClick={() => selectRoute("agent")}><Icon name="sparkles" size={16} />Project agent</button>
            </div></fieldset>
            <div className="route-description"><span className="route-network-icon">{route === "user" ? "Ξ" : "ℏ"}</span><div><strong>{network}</strong><span>{route === "user" ? "Uniswap · Signed in your wallet" : "SaucerSwap · Restricted project funds"}</span></div><span className="tag">Swap target</span></div>
            <div className="form-field"><label htmlFor="token-in">From token</label><input id="token-in" autoComplete="off" spellCheck={false} placeholder={route === "user" ? "Token contract address (0x…)" : "Native HBAR"} value={route === "user" ? draft.tokenIn : "HBAR"} readOnly={route === "agent"} onChange={event => setDraft({ ...draft, tokenIn: event.target.value })} /></div>
            <div className="form-field"><label htmlFor="token-out">To token</label><input id="token-out" autoComplete="off" spellCheck={false} placeholder={route === "user" ? "Token contract address (0x…)" : "Hedera token ID (0.0.…)"} value={draft.tokenOut} onChange={event => setDraft({ ...draft, tokenOut: event.target.value })} /></div>
            <div className="form-row">
              <div className="form-field"><label htmlFor="trade-amount">Amount</label><input id="trade-amount" inputMode="decimal" autoComplete="off" placeholder="0.00" value={draft.amount} onChange={event => setDraft({ ...draft, amount: event.target.value })} /></div>
              <div className="form-field slippage-field"><label htmlFor="slippage">Max. slippage</label><div className="input-suffix"><input id="slippage" inputMode="decimal" value={draft.slippage} onChange={event => setDraft({ ...draft, slippage: event.target.value })} /><span>%</span></div></div>
            </div>
            <div className="form-separator" />
            <button type="submit" className="button button-primary investigate-button" disabled aria-describedby="investigate-reason"><Icon name="search" size={17} />Investigate trade</button>
            <p className="form-help" id="investigate-reason"><Icon name="lock" size={14} />{walletReady ? "Signed login and live investigation services are required." : "Connect MetaMask on Hedera Testnet to begin."}</p>
          </form>
        </section>
        <ReviewPanel />
      </div>
      <section className="accountability" aria-labelledby="accountability-title">
        <div className="section-heading"><h2 id="accountability-title">Accountability at every step</h2><span>Investigation, execution and evaluation stay independent.</span></div>
        <div className="accountability-grid">
          <div className="lifecycle-card"><span className="lifecycle-icon"><Icon name="shield" /></span><h3>Policy decision</h3><span className="lifecycle-state">Awaiting review</span><p>No decision has been made. Verified evidence and deterministic checks come first.</p></div>
          <div className="lifecycle-card"><span className="lifecycle-icon"><Icon name="swap" /></span><h3>Trade execution</h3><span className="lifecycle-state">Not eligible</span><p>Authorization, a current quote and verified audit proof are required to execute.</p></div>
          <div className="lifecycle-card"><span className="lifecycle-icon"><Icon name="clock" /></span><h3>Prediction evaluation</h3><span className="lifecycle-state">Not committed</span><p>A committed forecast is evaluated after its deadline, even if the trade never executes.</p></div>
        </div>
      </section>
    </>
  );
}
