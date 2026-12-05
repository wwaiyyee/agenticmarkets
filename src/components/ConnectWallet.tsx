"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";

export function ConnectWallet() {
  return (
    <div className="wallet-control">
      <ConnectButton label="Connect Wallet" accountStatus="address" chainStatus="none" showBalance={false} />
    </div>
  );
}
