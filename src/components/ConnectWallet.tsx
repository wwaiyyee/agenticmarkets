"use client";
import { useEffect, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { connectionChain, walletChains } from "@/lib/wagmi";

export function ConnectWallet() {
  const [mounted, setMounted] = useState(false);
  const account = useAccount();
  const connection = useConnect();
  const disconnection = useDisconnect();
  const switching = useSwitchChain();
  useEffect(() => setMounted(true), []);
  const pending = connection.isPending || disconnection.isPending || switching.isPending;
  const supported = walletChains.some(chain => chain.id === account.chainId);
  return <div className="wallet-control">
    {!account.isConnected ? <button type="button" className="button button-primary wallet-connect" disabled={!mounted || pending} onClick={() => {
      const connector = connection.connectors[0];
      if (connector) connection.connect({ connector, chainId: connectionChain.id });
    }}>{connection.isPending ? "Connecting…" : "Connect Wallet"}</button> : <>
      <label className="wallet-network"><span className="sr-only">Wallet network</span><select aria-label="Wallet network" disabled={pending} value={supported ? account.chainId : "unsupported"} onChange={event => {
        const chain = walletChains.find(candidate => String(candidate.id) === event.target.value);
        if (chain) switching.switchChain({ chainId: chain.id });
      }}>
        {!supported && <option value="unsupported">Unsupported network</option>}
        {walletChains.map(chain => <option key={chain.id} value={chain.id}>{chain.name}</option>)}
      </select></label>
      <details className="wallet-account">
        <summary aria-label="Connected account"><span className="wallet-avatar" aria-hidden="true">{account.address?.slice(2, 4)}</span><span>{account.address?.slice(0, 4)}…{account.address?.slice(-4)}</span><span className="wallet-chevron" aria-hidden="true" /></summary>
        <div className="wallet-account-menu">
          <span className="wallet-account-address">{account.address}</span>
          <button type="button" className="button button-secondary" disabled={pending} onClick={() => disconnection.disconnect()}>Disconnect</button>
        </div>
      </details>
    </>}
    {connection.error && <p role="alert">MetaMask connection unavailable or rejected. Install the browser extension and try again.</p>}
    {switching.error && <p role="alert">Network switch failed or was rejected. Select a testnet to try again.</p>}
    {disconnection.error && <p role="alert">Could not disconnect. Try again.</p>}
  </div>;
}
