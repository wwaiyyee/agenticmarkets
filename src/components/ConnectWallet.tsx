"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";

export function ConnectWallet() {
  return <ConnectButton.Custom>{({ mounted, account, chain, openConnectModal, openAccountModal, openChainModal }) => (
    <div className="wallet-control">
      {!account ? <button type="button" className="button button-primary" disabled={!mounted} onClick={openConnectModal}>Connect Wallet</button>
        : <>
          {chain?.unsupported && <button type="button" className="button button-secondary" onClick={openChainModal}>Wrong network</button>}
          <button type="button" className="button button-primary" onClick={openAccountModal} aria-label={`Account ${account.displayName}`}>{account.displayName}</button>
        </>}
    </div>
  )}</ConnectButton.Custom>;
}
