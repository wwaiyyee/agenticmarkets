"use client";
import { useCallback, useEffect, useState } from "react";
import { useAccount, useSendTransaction, useSwitchChain } from "wagmi";
import type { z } from "zod";
import type { TradeAnalysisStatusSchema } from "@/lib/trade-analysis-schema";

type State = z.infer<typeof TradeAnalysisStatusSchema>;
const SEPOLIA = 11155111;
const storageKey = (intentId: string) => `aura:signed-swap:${intentId}`;

function rememberedHash(intentId: string): `0x${string}` | null {
  try {
    const value = window.localStorage.getItem(storageKey(intentId));
    return value && /^0x[0-9a-f]{64}$/.test(value) ? value as `0x${string}` : null;
  } catch { return null; }
}

/**
 * Lets the owner sign the server-prepared Uniswap swap in MetaMask, then asks the server to verify
 * it. The transaction fields come only from the stored prepared transaction. The hash is kept per
 * intent so a reload offers verification instead of a second swap.
 */
export function SignPreparedSwap({ state, onChanged }: { state: State; onChanged?: () => void }) {
  const continuation = state.continuation;
  const intent = continuation?.intent;
  const transactions = continuation?.transactions ?? [];
  const { address, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const [hash, setHash] = useState<`0x${string}` | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const intentId = intent?.intentId;

  useEffect(() => { if (intentId) setHash(rememberedHash(intentId)); }, [intentId]);

  const verify = useCallback(async (transactionHash: `0x${string}`) => {
    setPending(true); setError(null);
    try {
      const response = await fetch(`/api/investigations/${state.investigationId}/execution`, {
        method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transactionHash }),
      });
      const body = await response.json().catch(() => ({})) as { status?: string; receipt?: { reason?: string }; error?: string };
      if (response.status === 200) { setMessage(`Swap ${body.status === "CONFIRMED" ? "confirmed and verified" : "recorded as failed"} by the server.`); onChanged?.(); return; }
      if (response.status === 202) { setMessage(`Not verified yet: ${body.receipt?.reason ?? "waiting for confirmations"}. Check again in a few seconds.`); return; }
      throw new Error(body.error ?? "Verification unavailable. Nothing was changed.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Verification unavailable. Nothing was changed.");
    } finally { setPending(false); }
  }, [state.investigationId, onChanged]);

  if (!continuation || !intent || !intentId || intent.network !== "ethereum-sepolia" || (continuation.status !== "PREPARED" && continuation.status !== "UNKNOWN")) return null;

  const swap = transactions.length === 1 && transactions[0].actionType === "SWAP" && transactions[0].calldata ? transactions[0] : null;
  if (!swap) {
    return <section className="panel demo-detail" aria-label="Sign swap"><h3>Sign the prepared swap</h3>
      <p role="alert">{transactions.length ? "This prepared sequence needs approval or permit steps that this screen does not support yet. Nothing was sent." : "No prepared transaction is stored for this intent."}</p></section>;
  }
  const expired = BigInt(swap.deadline) * 1000n <= BigInt(Date.now());
  const wrongWallet = !address || address.toLowerCase() !== swap.from.toLowerCase();

  async function sign() {
    if (!swap || !intentId) return;
    setPending(true); setError(null); setMessage(null);
    try {
      if (rememberedHash(intentId)) throw new Error("This intent was already signed. Verify the saved transaction instead of sending another swap.");
      if (chainId !== SEPOLIA) await switchChainAsync({ chainId: SEPOLIA });
      // Schema-validated 0x-hex fields from the stored prepared transaction.
      const hex = (value: string) => value as `0x${string}`;
      const sent = await sendTransactionAsync({ chainId: SEPOLIA, account: hex(swap.from), to: hex(swap.target), data: hex(swap.calldata!), value: BigInt(swap.value) });
      try { window.localStorage.setItem(storageKey(intentId), sent.toLowerCase()); } catch { /* The hash is still shown below. */ }
      setHash(sent.toLowerCase() as `0x${string}`);
      setPending(false);
      await verify(sent.toLowerCase() as `0x${string}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message.split("\n")[0] : "MetaMask did not send the transaction.");
      setPending(false);
    }
  }

  return <section className="panel demo-detail" aria-label="Sign swap">
    <h3>Sign the prepared swap</h3>
    <p>The server prepared exactly one Uniswap swap for the approved terms. MetaMask shows the router, value and data before you sign; AURA never holds your key.</p>
    <dl><dt>Router</dt><dd className="trade-reference">{swap.target}</dd><dt>Value (wei)</dt><dd>{swap.value}</dd><dt>Minimum output (raw units)</dt><dd>{intent.minOut}</dd><dt>Deadline (unix)</dt><dd>{swap.deadline}</dd></dl>
    {hash ? <>
      <p>Signed transaction: <a href={`https://sepolia.etherscan.io/tx/${hash}`} target="_blank" rel="noreferrer" className="trade-reference">{hash}</a></p>
      <button type="button" className="button button-primary" disabled={pending} onClick={() => void verify(hash)}>{pending ? "Checking…" : "Check verification"}</button>
    </> : expired ? <p role="alert">The prepared swap deadline has passed. Start a new investigation for fresh terms.</p>
      : wrongWallet ? <p role="alert">Connect the wallet that owns this investigation ({swap.from}) to sign.</p>
      : <button type="button" className="button button-primary" disabled={pending} onClick={() => void sign()}>{pending ? "Waiting for MetaMask…" : "Sign swap in MetaMask"}</button>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
