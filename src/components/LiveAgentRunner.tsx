"use client";
import { useState } from "react";
import { z } from "zod";
import { useWalletSession } from "@/lib/wallet-session";
import { AnalysisResultSchema, AnalysisResults, type AnalysisResult } from "./AnalysisResults";
export function LiveAgentRunner() {
  const session = useWalletSession();
  const [chain, setChain] = useState("296");
  const [symbol, setSymbol] = useState("");
  const [token, setToken] = useState("");
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(preview = false, proposal = false) {
    setPending(true); setError(null); setResult(null);
    try {
      const response = await fetch(proposal ? "/api/proposed-trade-analysis" : preview ? "/api/analysis-preview" : "/api/investigate", preview || proposal ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ tokenSymbol: symbol, tokenAddress: token, chainId: Number(chain) }) });
      const body: unknown = await response.json();
      if (!response.ok) throw new Error(z.object({ error: z.string() }).parse(body).error);
      setResult(AnalysisResultSchema.parse(body));
    } catch (e) { setError(e instanceof Error ? e.message : "Analysis failed"); }
    finally { setPending(false); }
  }
  return <section className="panel demo-detail" aria-labelledby="live-run-title">
    <p className="eyebrow">READ-ONLY ANALYSIS · OPTIONAL ENS ATTRIBUTION</p><h2 id="live-run-title">Run the six agents</h2>
    <p>Public analyses are unsigned. A signed-in investigation asks the backend to sign and verify the Liquidity report through ENS; failed verification withholds that report. No swaps are submitted. Each network uses separate same-network trades.</p>
    <button type="button" className="button button-primary" disabled={pending} onClick={() => void run(false, true)}>Analyze 1,000 HBAR → USDC · 5 HBAR AI tariff</button>
    <button type="button" className="button button-secondary" disabled={pending} onClick={() => void run(true)}>Analyze live HBAR market</button>
    <p>Analyze wrapped HBAR on Hedera Testnet using live SaucerSwap candles and Mirror Node controls. Trade-cost checks remain partial until a quote and amount are supplied.</p>
    <form onSubmit={event => { event.preventDefault(); void run(); }}>
      <div className="stress-controls"><label>Investigation network<select value={chain} onChange={e => { setChain(e.target.value); setResult(null); }}><option value="296">Hedera Testnet</option><option value="11155111">Ethereum Sepolia</option></select></label>
      <label>Token symbol<input value={symbol} required maxLength={32} onChange={e => setSymbol(e.target.value)} /></label>
      <label>Token ID or address<input value={token} required maxLength={80} placeholder={chain === "296" ? "HBAR (wrapped context) or 0.0.x" : "0x…"} onChange={e => setToken(e.target.value)} /></label></div>
      {!session.authenticated && <button type="button" className="button button-secondary" disabled={!session.walletReady || session.pending} onClick={session.signIn}>Sign in to run agents</button>}
      <button type="submit" className="button button-primary" disabled={!session.authenticated || pending}>{pending ? "Running agents and verifying Liquidity…" : "Investigate + verify Liquidity identity"}</button>
    </form>
    {session.error && <p role="alert">{session.error}</p>}{error && <p role="alert">{error}</p>}
    {!session.walletReady && <p>Connect your wallet on Hedera Testnet in the header, then sign in. The investigation network is selected separately.</p>}
    {result && <AnalysisResults result={result} />}
  </section>;
}
