"use client";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseUnits } from "viem";
import { useWalletSession } from "@/lib/wallet-session";
import { TradeAnalysisInputSchema, TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { StoredTradeView } from "./StoredTradeView";
import { serviceFeeLabel, serviceFeeRaw } from "@/lib/service-fee";
import { formatAmount } from "@/lib/run-view";
import { continuationInProgress } from "./ReviewPanel";
import Link from "next/link";
function TradeForm() {
  const [network, setNetwork] = useState("hedera-testnet");
  const [amount, setAmount] = useState("1"), [slippage, setSlippage] = useState("1");
  const [pending, setPending] = useState(false), [error, setError] = useState<string | null>(null), [id, setId] = useState<string | null>(null);
  const reservation = useRef<{ terms: string; key: string } | null>(null);
  const hedera = network === "hedera-testnet";
  const result = useQuery({ queryKey: ["stored-trade", id], enabled: Boolean(id), retry: false, gcTime: 0,
    queryFn: async () => {
      const response = await fetch(`/api/investigations/${id}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 401 ? "Session expired. Sign in again to read your result." : "Stored result unavailable. Retry from your history.");
      return TradeAnalysisStatusSchema.parse(await response.json());
    }, refetchInterval: query => query.state.data && (query.state.data.status === "RUNNING" || continuationInProgress(query.state.data)) ? 2000 : false,
  });
  async function submit() {
    setError(null); setPending(true); setId(null);
    try {
      if (!/^\d+(\.\d+)?$/.test(amount) || (amount.split(".")[1]?.length ?? 0) > (hedera ? 8 : 18)) throw new Error("Enter an exact positive native-token amount without excess decimals.");
      if (!/^\d+(\.\d{1,2})?$/.test(slippage)) throw new Error("Slippage supports up to two decimal places.");
      const input = TradeAnalysisInputSchema.parse({ network, tokenOut: hedera ? "0.0.1183558" : "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", tokenSymbol: hedera ? "SAUCE" : "USDC",
        amountIn: parseUnits(amount, hedera ? 8 : 18).toString(), slippageBps: Number(parseUnits(slippage, 2)) });
      const terms = JSON.stringify(input);
      if (reservation.current?.terms !== terms) reservation.current = { terms, key: crypto.randomUUID() };
      const response = await fetch("/api/investigations", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "Idempotency-Key": reservation.current!.key }, body: terms });
      if (!response.ok) throw new Error(response.status === 401 ? "Signed login expired. Sign in again." : response.status === 429 ? "Investigation limit reached. Wait before retrying." : "Analysis unavailable. Retry these same terms to recover the stored request.");
      const state = TradeAnalysisStatusSchema.parse(await response.json()); setId(state.investigationId); reservation.current = null;
    } catch (cause) { setError(cause instanceof Error && cause.name !== "ZodError" ? cause.message : "Check amount and slippage (0.01–50%)."); }
    finally { setPending(false); }
  }
  return <><section className="panel demo-detail trade-form"><h2>Investigate a supported swap</h2><p>Six AI agents check the trade before anything moves. This analysis submits no swap or service payment; you approve any swap afterwards.</p>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}><div className="stress-controls">
      <label>Supported pair<select disabled={pending} value={network} onChange={event => { setNetwork(event.target.value); setAmount(""); setId(null); setError(null); reservation.current = null; }}><option value="hedera-testnet">Hedera Testnet · HBAR → SAUCE</option><option value="ethereum-sepolia">Ethereum Sepolia · ETH → USDC</option></select></label>
      <label>Amount ({hedera ? "HBAR" : "ETH"})<input disabled={pending} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></label>
      <label>Maximum slippage (%)<input disabled={pending} inputMode="decimal" value={slippage} onChange={event => setSlippage(event.target.value)} /></label></div>
      <p className="form-note fee-note">AURA fee: <strong>{serviceFeeLabel} of the swap</strong>{(() => { try { const fee = serviceFeeRaw(parseUnits(amount || "0", hedera ? 8 : 18).toString()); return fee ? <> ({formatAmount(fee, hedera ? "HBAR" : "ETH", 6)})</> : null; } catch { return null; } })()}, charged only if the swap executes. Analysis is free. Not collected on testnet.</p>
      <p className="form-note">Destination: {hedera ? "SAUCE · 0.0.1183558" : "USDC on Sepolia"}. Choosing a network does not switch your wallet or authorize execution.</p>
      <button type="submit" className="button button-primary" disabled={pending || result.data?.status === "RUNNING"}>{pending ? "Collecting quote, agent findings and ENS proof…" : "Analyze supported swap"}</button></form>
    {pending && <div role="status"><label htmlFor="analysis-progress">Fetching a quote and starting the agents…</label><progress id="analysis-progress" aria-label="Analysis in progress" /></div>}
    {error && <p role="alert">{error}</p>}{id && <p className="form-note"><Link href={`/investigations/${id}`}>Open saved investigation</Link></p>}</section>
    {id && (result.isPending ? <p role="status">Loading stored result…</p> : result.isError ? <p role="alert">{result.error.message}</p> : result.data && <StoredTradeView state={result.data} onChanged={() => void result.refetch()} onRerun={() => { window.scrollTo({ top: 0, behavior: "smooth" }); void submit(); }} />)}</>;
}
export function InvestigationWorkspace() {
  const session = useWalletSession();
  if (session.authenticated && session.address) return <TradeForm key={session.address.toLowerCase()} />;
  return <section className="panel demo-detail"><h2>Sign in to investigate</h2><p>Connect MetaMask on Hedera Testnet or Sepolia using the header, then sign a login message. Both supported quote networks use this private session.</p><button type="button" className="button button-primary" disabled={!session.walletReady || session.pending || session.checking} onClick={session.signIn}>{session.pending ? "Waiting for signature…" : session.checking ? "Checking session…" : "Sign in with wallet"}</button>{session.error && <p role="alert">{session.error}</p>}</section>;
}
