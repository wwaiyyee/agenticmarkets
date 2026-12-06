"use client";
import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { parseUnits } from "viem";
import { useWalletSession } from "@/lib/wallet-session";
import { TradeAnalysisInputSchema, TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";
import { StoredTradeView } from "./StoredTradeView";
import { PRICING_NOTE, analysisPriceLabel } from "@/lib/service-fee";
import { payFee, useFeeSchedule, walletErrorMessage } from "@/lib/fee-payment";
import { formatAmount } from "@/lib/run-view";
import { continuationInProgress } from "./ReviewPanel";
import Link from "next/link";
function TradeForm() {
  const [network, setNetwork] = useState("hedera-testnet");
  const [amount, setAmount] = useState("1"), [slippage, setSlippage] = useState("1");
  const [pending, setPending] = useState(false), [error, setError] = useState<string | null>(null), [id, setId] = useState<string | null>(null);
  // One idempotency key and at most one fee payment per set of terms, so a retry never pays twice.
  const reservation = useRef<{ terms: string; key: string; feeTx?: `0x${string}` } | null>(null);
  const fees = useFeeSchedule(), [stage, setStage] = useState<string | null>(null);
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
      const current = reservation.current!;
      if (hedera && fees.enabled && !current.feeTx) {
        setStage(`Confirm the ${formatAmount(fees.analysisFeeTinybars, "HBAR")} analysis fee in your wallet…`);
        try { current.feeTx = await payFee(fees, BigInt(fees.analysisFeeTinybars)); }
        catch (cause) { throw new Error(walletErrorMessage(cause)); }
      }
      setStage(current.feeTx ? "Verifying your payment on Hedera, then starting the agents…" : null);
      const response = await fetch("/api/investigations", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "Idempotency-Key": current.key, ...(current.feeTx ? { "X-Aura-Fee-Tx": current.feeTx } : {}) }, body: terms });
      if (response.status === 402) throw new Error(`${(await response.json().catch(() => ({})) as { error?: string }).error ?? "The analysis fee could not be verified."} Retry to reuse the same payment.`);
      if (!response.ok) throw new Error(response.status === 401 ? "Signed login expired. Sign in again." : response.status === 429 ? "Investigation limit reached. Wait before retrying." : "Analysis unavailable. Retry these same terms to recover the stored request.");
      const state = TradeAnalysisStatusSchema.parse(await response.json()); setId(state.investigationId); reservation.current = null;
    } catch (cause) { setError(cause instanceof Error && cause.name !== "ZodError" ? cause.message : "Check amount and slippage (0.01–50%)."); }
    finally { setPending(false); setStage(null); }
  }
  return <><section className="panel demo-detail trade-form"><h2>Investigate a supported swap</h2><p className="questions"><strong>Should I trade? Under what conditions? Can I trust the answer?</strong> Six AI agents answer, each signed by its ENS identity, with the forecast recorded on Hedera before the outcome.</p><p>This analysis submits no swap or service payment; you approve any swap afterwards.</p>
    <form onSubmit={event => { event.preventDefault(); void submit(); }}><div className="stress-controls">
      <label>Supported pair<select disabled={pending} value={network} onChange={event => { setNetwork(event.target.value); setAmount(""); setId(null); setError(null); reservation.current = null; }}><option value="hedera-testnet">Hedera Testnet · HBAR → SAUCE</option><option value="ethereum-sepolia">Ethereum Sepolia · ETH → USDC</option></select></label>
      <label>Amount ({hedera ? "HBAR" : "ETH"})<input disabled={pending} inputMode="decimal" value={amount} onChange={event => setAmount(event.target.value)} /></label>
      <label>Maximum slippage (%)<input disabled={pending} inputMode="decimal" value={slippage} onChange={event => setSlippage(event.target.value)} /></label></div>
      {hedera && fees.enabled
        ? <p className="form-note fee-note">Analysis fee: <strong>{formatAmount(fees.analysisFeeTinybars, "HBAR")}</strong>, paid from your wallet on Hedera Testnet when you start. Swap fee: <strong>{fees.swapFeeBps / 100}%</strong> of the swap, paid when you approve it.</p>
        : <p className="form-note fee-note">Deep investigation: <strong>{analysisPriceLabel} per analysis</strong>. AURA adds no fee to the swap{PRICING_NOTE ? ` · ${PRICING_NOTE}` : ""}.</p>}
      <p className="form-note">Destination: {hedera ? "SAUCE · 0.0.1183558" : "USDC on Sepolia"}. Choosing a network does not switch your wallet or authorize execution.</p>
      <button type="submit" className="button button-primary" disabled={pending || result.data?.status === "RUNNING"}>{pending ? "Collecting quote, agent findings and ENS proof…" : "Analyze supported swap"}</button></form>
    {pending && <div role="status"><label htmlFor="analysis-progress">{stage ?? "Fetching a quote and starting the agents…"}</label><progress id="analysis-progress" aria-label="Analysis in progress" /></div>}
    {error && <p role="alert">{error}</p>}{id && <p className="form-note"><Link href={`/investigations/${id}`}>Open saved investigation</Link></p>}</section>
    {id && (result.isPending ? <p role="status">Loading stored result…</p> : result.isError ? <p role="alert">{result.error.message}</p> : result.data && <StoredTradeView state={result.data} onChanged={() => void result.refetch()} onRerun={() => { window.scrollTo({ top: 0, behavior: "smooth" }); void submit(); }} />)}</>;
}
export function InvestigationWorkspace() {
  const session = useWalletSession();
  if (session.authenticated && session.address) return <TradeForm key={session.address.toLowerCase()} />;
  return <section className="panel demo-detail"><h2>Sign in to investigate</h2><p>Connect MetaMask on Hedera Testnet or Sepolia using the header, then sign a login message. Both supported quote networks use this private session.</p><button type="button" className="button button-primary" disabled={!session.walletReady || session.pending || session.checking} onClick={session.signIn}>{session.pending ? "Waiting for signature…" : session.checking ? "Checking session…" : "Sign in with wallet"}</button>{session.error && <p role="alert">{session.error}</p>}</section>;
}
