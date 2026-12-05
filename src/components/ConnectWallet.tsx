"use client";

import { useState } from "react";
import { BaseError } from "viem";
import { useConnect, useAccount, useConnectors, useDisconnect, useSwitchChain } from "wagmi";
import { Icon } from "./Icon";
import { connectionChain } from "@/lib/wagmi";
import { truncateIdentity } from "@/utils/scaffold-hbar/identity";

type Action = "connect" | "disconnect" | "switch";

function errorMessage(error: unknown): string {
  if (error instanceof BaseError) return error.shortMessage;
  return error instanceof Error ? error.message : "Wallet request failed. Please try again.";
}

export function ConnectWallet() {
  const { address, chainId, isConnected, isConnecting, isReconnecting } = useAccount();
  const connectors = useConnectors();
  const { connectAsync: connect } = useConnect();
  const { disconnectAsync: disconnect } = useDisconnect();
  const { switchChainAsync: switchChain } = useSwitchChain();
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

  const status = isReconnecting ? "Reconnecting wallet…" : isConnected && onConnectionNetwork ? "Wallet connected" : isConnected ? "Wrong network" : "Wallet disconnected";
  const messages = <>
    {error && <p className="wallet-error" role="alert">{error}</p>}
    {missingWallet && <a className="install-link" href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer">Get MetaMask</a>}
  </>;

  return (
    <div className="wallet-control">
      {isConnected && address ? (
        <details className="wallet-dropdown" open={!onConnectionNetwork || undefined}>
          <summary aria-label="Wallet account menu" className="wallet-trigger">
            <span className={`wallet-led ${onConnectionNetwork ? "ready" : "warning"}`} />
            {truncateIdentity(address)}<Icon name="chevron" size={14} />
          </summary>
          <div className="wallet-popover">
            <p className="wallet-status">{status}</p>
            <span className="field-label">METAMASK ACCOUNT</span>
            <code className="full-address">{address}</code>
            <p className="wallet-hint">{onConnectionNetwork ? connectionChain.name : "Unsupported network"} · Chain {chainId}</p>
            {!onConnectionNetwork && <>
              <p role="alert" className="notice">Switch to Hedera Testnet to continue. Sepolia is reserved for the swap step.</p>
              <button type="button" className="button button-primary" disabled={busy} onClick={() => void request("switch", () => switchChain({ chainId: connectionChain.id }))}>Switch to Hedera Testnet</button>
            </>}
            {action === "switch" && <p role="status" className="wallet-hint">Confirm the network change in MetaMask.</p>}
            <button type="button" className="button button-secondary wallet-disconnect" disabled={busy} onClick={() => void request("disconnect", () => disconnect({}))}>{action === "disconnect" ? "Disconnecting…" : "Disconnect"}</button>
            {messages}
            <p className="wallet-footnote">Connection shares your public address. Signed login is still required for private actions.</p>
          </div>
        </details>
      ) : (
        <>
          <button type="button" className="button button-primary connect-button" disabled={busy} onClick={connectMetaMask}><Icon name="wallet" size={17} />{busy ? "Connecting…" : "Connect MetaMask"}</button>
          {(action === "connect" || error) && <div className="wallet-popover">
            {action === "connect" && <p role="status" className="wallet-hint">Approve the connection to Hedera Testnet in MetaMask.</p>}
            {messages}
          </div>}
          <span className="sr-only">{status}</span>
        </>
      )}
    </div>
  );
}
