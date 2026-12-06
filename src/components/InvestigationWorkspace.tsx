"use client";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseUnits } from "viem";
import { useWalletSession } from "@/lib/wallet-session";
import { TradeAnalysisInputSchema, TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { ProgressBar } from "./ProgressBar";
import { StaggeredSelect } from "./StaggeredSelect";
import { StoredTradeView } from "./StoredTradeView";
import { PRICING_NOTE, analysisPriceLabel } from "@/lib/service-fee";
import { continuationInProgress } from "./ReviewPanel";
import Link from "next/link";
function TradeForm() {
  const [network, setNetwork] = useState("hedera-testnet");
  const [amount, setAmount] = useState("1"), [slippage, setSlippage] = useState("1");
  const [pending, setPending] = useState(false), [error, setError] = useState<string | null>(null), [id, setId] = useState<string | null>(null);
  const advancedOptions = useRef<HTMLDetailsElement>(null);
  const reservation = useRef<{ terms: string; key: string } | null>(null);
  const hedera = network === "hedera-testnet";
  const result = useQuery({ queryKey: ["stored-trade", id], enabled: Boolean(id), retry: false, gcTime: 0,
    queryFn: async () => {
      const response = await fetch(`/api/investigations/${id}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 401 ? "Sign in again to open this report." : "This report could not load. Try opening it from Reports.");
      return TradeAnalysisStatusSchema.parse(await response.json());
    }, refetchInterval: query => query.state.data && (query.state.data.status === "RUNNING" || continuationInProgress(query.state.data)) ? 2000 : false,
  });
  async function submit() {
    setError(null); setPending(true); setId(null);
    try {
      const decimals = hedera ? 8 : 18;
      if (!/^\d+(\.\d+)?$/.test(amount) || (amount.split(".")[1]?.length ?? 0) > decimals) {
        throw new Error("Enter a positive amount with up to " + decimals + " decimal places.");
      }
      const rawAmount = parseUnits(amount, decimals);
      if (rawAmount === 0n) throw new Error("Enter an amount greater than zero.");
      if (rawAmount >= (1n << 256n)) throw new Error("Enter a smaller amount.");
      const slippageBps = /^\d+(\.\d{1,2})?$/.test(slippage) ? Number(parseUnits(slippage, 2)) : 0;
      if (slippageBps < 1 || slippageBps > 5000) {
        if (advancedOptions.current) advancedOptions.current.open = true;
        throw new Error("Maximum price change must be between 0.01% and 50%, with up to two decimal places.");
      }
      const input = TradeAnalysisInputSchema.parse({ network, tokenOut: hedera ? "0.0.1183558" : "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", tokenSymbol: hedera ? "SAUCE" : "USDC",
        amountIn: rawAmount.toString(), slippageBps });
      const terms = JSON.stringify(input);
      if (reservation.current?.terms !== terms) reservation.current = { terms, key: crypto.randomUUID() };
      const response = await fetch("/api/investigations", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "Idempotency-Key": reservation.current!.key }, body: terms });
      if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Sign in again." : response.status === 429 ? "Too many requests. Wait a moment and try again." : "Could not start the check. Try again with the same pair and amount to recover your report.");
      const state = TradeAnalysisStatusSchema.parse(await response.json()); setId(state.investigationId); reservation.current = null;
    } catch (cause) { setError(cause instanceof Error && cause.name !== "ZodError" ? cause.message : "Could not start the check. Try again."); }
    finally { setPending(false); }
  }
  return <><section className="panel demo-detail trade-form"><h2>Investigate a supported swap</h2><p className="questions"><strong>Should I trade? Under what conditions? Can I trust the answer?</strong> Six AI agents answer, each signed by its ENS identity, with the forecast recorded on Hedera before the outcome.</p><p>This analysis submits no swap or service payment; you approve any swap afterwards.</p>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}><div className="stress-controls">
      <label>Supported pair<StaggeredSelect label="Supported pair" disabled={pending} value={network} onChange={value => { setNetwork(value); setAmount(""); setId(null); setError(null); reservation.current = null; }} options={[{ value: "hedera-testnet", label: "Hedera Testnet · HBAR → SAUCE" }, { value: "ethereum-sepolia", label: "Ethereum Sepolia · ETH → USDC" }]} /></label>
      <label>Amount ({hedera ? "HBAR" : "ETH"})<input disabled={pending} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></label>
      <label>Maximum slippage (%)<input disabled={pending} inputMode="decimal" value={slippage} onChange={event => setSlippage(event.target.value)} /></label></div>
      <p className="form-note fee-note">Deep investigation: <strong>{analysisPriceLabel} per analysis</strong>. AURA adds no fee to the swap{PRICING_NOTE ? ` · ${PRICING_NOTE}` : ""}.</p>
      <p className="form-note">Destination: {hedera ? "SAUCE · 0.0.1183558" : "USDC on Sepolia"}. Choosing a network does not switch your wallet or authorize execution.</p>
      <button type="submit" className="button button-primary" disabled={pending || result.data?.status === "RUNNING"}>{pending ? "Collecting quote, agent findings and ENS proof…" : "Analyze supported swap"}</button></form>
    {pending && <div role="status"><ProgressBar label="Fetching a quote and starting the agents…" /></div>}
    {error && <p role="alert">{error}</p>}{id && <p className="form-note"><Link href={`/investigations/${id}`}>Open saved investigation</Link></p>}</section>
    {id && (result.isPending ? <p role="status">Loading stored result…</p> : result.isError ? <p role="alert">{result.error.message}</p> : result.data && <StoredTradeView state={result.data} onChanged={() => void result.refetch()} onRerun={() => { window.scrollTo({ top: 0, behavior: "smooth" }); void submit(); }} />)}</>;
}
export function InvestigationWorkspace() {
  const session = useWalletSession();
  if (session.authenticated && session.address) return <TradeForm key={session.address.toLowerCase()} />;
  return <section className="panel demo-detail">
    <h2>Sign in to start</h2>
    <p>{session.walletReady ? "Confirm a sign-in message to save reports to your wallet account." : "Connect MetaMask on Hedera Testnet or Sepolia, then sign in."}</p>
    <button type="button" className="button button-primary" disabled={!session.walletReady || session.pending || session.checking} onClick={session.signIn}>
      {session.pending ? "Waiting for your wallet..." : session.checking ? "Checking sign-in..." : "Sign in with wallet"}
    </button>
    {session.error && <p role="alert">{session.error}</p>}
  </section>;
}
