"use client";
import { useEffect, useState } from "react";
import Image from "next/image";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { connectionChain, walletChains } from "@/lib/wagmi";
import { WalletDialog } from "./WalletDialog";

function ChainMark({ id }: { id: number }) {
  return <span className="wallet-chain-mark" aria-hidden="true">{id === 296 ? <Image src="/Hedera-Icon-White.svg" width={24} height={24} alt="" /> : <span>Ξ</span>}</span>;
}

export function ConnectWallet() {
  const [mounted, setMounted] = useState(false);
  const [modal, setModal] = useState<"account" | "network" | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const account = useAccount();
  const connection = useConnect();
  const disconnection = useDisconnect();
  const switching = useSwitchChain();
  useEffect(() => setMounted(true), []);
  const pending = connection.isPending || disconnection.isPending || switching.isPending;
  const chain = walletChains.find(candidate => candidate.id === account.chainId);
  const shortAddress = account.address ? `${account.address.slice(0, 4)}…${account.address.slice(-4)}` : "Account unavailable";
  const switchError = switching.error ? <p role="alert">Network switch failed or was rejected. Select a testnet to try again.</p> : null;
  return <div className="wallet-control">
    {!account.isConnected ? <button type="button" className="button button-primary wallet-connect" disabled={!mounted || pending} onClick={() => {
      const connector = connection.connectors[0];
      if (connector) connection.connect({ connector, chainId: connectionChain.id });
    }}>{connection.isPending ? "Connecting…" : "Connect Wallet"}</button> : <>
      <button type="button" className="wallet-network-trigger" aria-label="Wallet network" aria-haspopup="dialog" onClick={() => setModal("network")}><span className="wallet-network-name">{chain?.name ?? "Unsupported network"}</span><span className="wallet-chevron" aria-hidden="true" /></button>
      <button type="button" className="wallet-account-trigger" aria-label="Connected account" aria-haspopup="dialog" onClick={() => { setCopyState("idle"); setModal("account"); }}><span className="wallet-avatar" aria-hidden="true">🤯</span><span>{shortAddress}</span><span className="wallet-chevron" aria-hidden="true" /></button>
      {modal === "account" && <WalletDialog title="Wallet account" account onClose={() => setModal(null)}>
        <div className="wallet-account-profile"><span className="wallet-avatar wallet-avatar-large" aria-hidden="true">🤯</span><h3 title={account.address}>{shortAddress}</h3></div>
        <div className="wallet-account-actions">
          <button type="button" onClick={async () => {
            if (!account.address) return;
            try { await navigator.clipboard.writeText(account.address); setCopyState("copied"); } catch { setCopyState("error"); }
          }}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="7" width="12" height="14" rx="2" /><path d="M15 7V3H4v14h4" /></svg>{copyState === "copied" ? "Copied" : "Copy Address"}</button>
          <button type="button" disabled={pending} onClick={() => disconnection.disconnect(undefined, { onSuccess: () => setModal(null) })}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5V3H4v18h10v-2M10 12h12m-4-4 4 4-4 4" /></svg>{disconnection.isPending ? "Disconnecting…" : "Disconnect"}</button>
        </div>
        {copyState === "copied" && <p className="sr-only" role="status">Address copied</p>}
        {copyState === "error" && <p role="alert">Could not copy the address. You can copy it below.</p>}
        <p className="wallet-full-address">{account.address}</p>
        {disconnection.error && <p role="alert">Could not disconnect. Try again.</p>}
      </WalletDialog>}
      {modal === "network" && <WalletDialog title="Switch Networks" onClose={() => setModal(null)}>
        <div className="wallet-network-list">{walletChains.map(candidate => <button type="button" key={candidate.id} className="wallet-network-option" aria-label={`${candidate.name}${account.chainId === candidate.id ? " Connected" : ""}`} aria-pressed={account.chainId === candidate.id} disabled={pending} onClick={() => {
          if (candidate.id === account.chainId) { setModal(null); return; }
          switching.switchChain({ chainId: candidate.id }, { onSuccess: () => setModal(null) });
        }}><ChainMark id={candidate.id} /><span>{candidate.name}</span>{account.chainId === candidate.id && <span className="wallet-connected-status">Connected<span aria-hidden="true" /></span>}{switching.isPending && switching.variables?.chainId === candidate.id && <span className="wallet-connected-status">Switching…</span>}</button>)}</div>
        {switchError}
      </WalletDialog>}
    </>}
    {connection.error && <p role="alert">MetaMask connection unavailable or rejected. Install the browser extension and try again.</p>}
    {modal !== "network" && switchError}
    {modal !== "account" && disconnection.error && <p role="alert">Could not disconnect. Try again.</p>}
  </div>;
}
