"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Icon } from "./Icon";

export function ConnectWallet() {
  return (
    <div className="wallet-control">
      <ConnectButton.Custom>
        {({ account, chain, openAccountModal, openChainModal, openConnectModal, mounted }) => {
          const connected = mounted && account && chain;

          if (!connected) {
            return (
              <button
                type="button"
                className="button button-primary connect-button"
                onClick={openConnectModal}
                data-testid="rk-connect-button"
              >
                <Icon name="wallet" size={16} />
                Connect Wallet
              </button>
            );
          }

          if (chain.unsupported) {
            return (
              <button
                type="button"
                className="button button-warning connect-button"
                onClick={openChainModal}
                data-testid="rk-wrong-network-button"
              >
                Wrong network
              </button>
            );
          }

          return (
            <button
              type="button"
              className="button button-secondary connect-button"
              onClick={openAccountModal}
              data-testid="rk-account-button"
            >
              <span className="wallet-dot" aria-hidden="true" />
              {account.displayName}
            </button>
          );
        }}
      </ConnectButton.Custom>
    </div>
  );
}
