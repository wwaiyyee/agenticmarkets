"use client";

import { useState } from "react";
import { BaseError } from "viem";
import { useConnect, useConnection, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { connectionChain } from "@/lib/wagmi";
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
  const onConnectionNetwork = chainId === connectionChain.id;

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
      const connection = await connect({ connector, chainId: connectionChain.id });
      if (connection.chainId !== connectionChain.id) {
        await disconnect({});
        throw new Error("Connection requires Hedera Testnet. Please switch networks in MetaMask and try again.");
      }
    });
  }

  return (
    <section className="wallet-card" aria-label="MetaMask wallet">
      <div className="wallet-card-top">
        <span className={`status-dot ${isConnected ? "connected" : ""}`} aria-hidden="true" />
        <span>{isReconnecting ? "Reconnecting wallet…" : isConnected && onConnectionNetwork ? "Wallet connected" : isConnected ? "Wrong network" : "Wallet disconnected"}</span>
      </div>

      {isConnected && address ? (
        <>
          <div className="account">
            <span className="field-label">METAMASK ACCOUNT</span>
            <strong title={address}>{truncateIdentity(address)}</strong>
            <code className="full-address">{address}</code>
          </div>
          <p className="network-name">{onConnectionNetwork ? connectionChain.name : "Unsupported network"} <span>· Chain {chainId}</span></p>
          {!onConnectionNetwork && <p role="alert" className="notice">Switch to Hedera Testnet to continue. Sepolia is reserved for the swap step.</p>}
          <div className="network-options" aria-label="Switch test network">
            {!onConnectionNetwork && (
              <button
                type="button"
                className="button button-secondary"
                disabled={busy}
                onClick={() => void request("switch", () => switchChain({ chainId: connectionChain.id }))}
              >
                Switch to Hedera Testnet
              </button>
            )}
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
