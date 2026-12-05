"use client";

import { useState } from "react";
import { BaseError } from "viem";
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { walletChains } from "@/lib/wagmi";
import { truncateIdentity } from "@/utils/scaffold-hbar/identity";

type Action = "connect" | "disconnect" | "switch";

function errorMessage(error: unknown): string {
  if (error instanceof BaseError) return error.shortMessage;
  return error instanceof Error ? error.message : "Wallet request failed. Please try again.";
}

export function ConnectWallet() {
  const { address, chainId, isConnected, isConnecting, isReconnecting } = useConnection();
  const connectors = useConnectors();
  const { mutateAsync: connect } = useConnect();
  const { mutateAsync: disconnect } = useDisconnect();
  const { mutateAsync: switchChain } = useSwitchChain();
  const [action, setAction] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missingWallet, setMissingWallet] = useState(false);
  const busy = action !== null || isConnecting || isReconnecting;
  const network = walletChains.find(chain => chain.id === chainId);

  async function request(nextAction: Action, operation: () => Promise<unknown>) {
    if (busy) return;
    setAction(nextAction);
    setError(null);
    setMissingWallet(false);
    try {
      await operation();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setAction(null);
    }
  }

  function connectMetaMask() {
    void request("connect", async () => {
      const connector = connectors.find(item => item.id === "metaMask");
      if (!connector || !(await connector.getProvider())) {
        setMissingWallet(true);
        throw new Error("MetaMask was not detected. Install or enable the browser extension, then reload this page.");
      }
      // Read the wallet's actual current chain first. Network changes are a separate user action.
      return connect({ connector });
    });
  }

  return (
    <section className="wallet-card" aria-label="MetaMask wallet">
      <div className="wallet-card-top">
        <span className={`status-dot ${isConnected ? "connected" : ""}`} aria-hidden="true" />
        <span>{isReconnecting ? "Reconnecting wallet…" : isConnected ? "Wallet connected" : "Wallet disconnected"}</span>
      </div>

      {isConnected && address ? (
        <>
          <div className="account">
            <span className="field-label">METAMASK ACCOUNT</span>
            <strong title={address}>{truncateIdentity(address)}</strong>
            <code className="full-address">{address}</code>
          </div>
          <p className="network-name">{network?.name ?? "Unsupported network"} <span>· Chain {chainId}</span></p>
          {!network && <p role="alert" className="notice">Switch to Ethereum Sepolia or Hedera Testnet to continue.</p>}
          <div className="network-options" aria-label="Switch test network">
            {walletChains.map(chain => (
              <button
                type="button"
                className="button button-secondary"
                key={chain.id}
                disabled={busy || chainId === chain.id}
                aria-pressed={chainId === chain.id}
                onClick={() => void request("switch", () => switchChain({ chainId: chain.id }))}
              >
                {chain.name}
              </button>
            ))}
          </div>
          {action === "switch" && <p role="status" className="wallet-hint">Confirm the network change in MetaMask.</p>}
          <button type="button" className="button button-disconnect" disabled={busy} onClick={() => void request("disconnect", () => disconnect({}))}>
            {action === "disconnect" ? "Disconnecting…" : "Disconnect"}
          </button>
        </>
      ) : (
        <>
          <h2>Start with your wallet</h2>
          <p className="wallet-hint">Use the MetaMask extension in this browser.</p>
          <button type="button" className="button button-primary" disabled={busy} onClick={connectMetaMask}>
            {busy ? "Connecting…" : "Connect MetaMask"}
          </button>
          {action === "connect" && <p role="status" className="wallet-hint">Check MetaMask to approve the connection.</p>}
        </>
      )}

      {error && <p className="wallet-error" role="alert">{error}</p>}
      {missingWallet && <a className="install-link" href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">Get MetaMask ↗</a>}
      <p className="wallet-footnote">Connecting shares your public address. It does not move funds or sign you in.</p>
    </section>
  );
}
