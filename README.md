# AURA

Testnet wallet foundation adapted from the official Scaffold HBAR Hedera Native starter (`hedera-dev/scaffold-hbar`, `hedera-demo`). Upstream MIT notices remain in LICENCE.

```bash
nvm use
npm ci
npm run dev
```

Open http://localhost:3000. The application lives in `src/`; root npm scripts own the app. No WalletConnect project ID is needed.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The Proof Wall demo routes, native WalletConnect/Reown connectors and unused contract tooling have been removed from the active application. The upstream implementation remains available at Git commit `0199b7d`; dependency-free identity and Mirror transaction-ID helpers are retained under `src/utils/scaffold-hbar/` for later reviewed integration. Their transaction lookups are not verified HCS proof and cannot authorize execution. No Hedera backend integration is claimed by this foundation.

## MetaMask connection

Install/unlock the MetaMask browser extension, click **Connect MetaMask** in the top-right header, then select MetaMask in the RainbowKit dialog. RainbowKit manages the connection, account/disconnect dialog, installation help and wrong-network chooser.

Only Hedera Testnet (296) is registered in the connection UI and is set as RainbowKit's initial chain. An external chain change shows RainbowKit's wrong-network state; only Hedera can be selected. Sepolia remains a future same-chain swap target and will need its own approved execution integration.

The stack uses RainbowKit 2.2.11, its compatible wagmi 2.19.5, and viem 2.39.0. `src/lib/metaMaskConnector.ts` supplies RainbowKit's typed custom-wallet metadata around the existing MetaMask-targeted injected connector. No WalletConnect connector, QR fallback, project ID or additional wallet is configured. The MetaMask icon is bundled from RainbowKit; its MIT notice is retained at `public/metamask-icon-LICENSE.txt`.

`src/lib/wagmi.ts` owns supported connection networks, `src/components/Providers.tsx` supplies the RainbowKit/wagmi/Query providers, and `src/components/ConnectWallet.tsx` renders the real RainbowKit `ConnectButton`. Tests render RainbowKit's actual dialogs against a test-only EIP-1193 provider; live RPC fetches are blocked in these tests.

This milestone establishes wallet connection only. Secure nonce/signature login and authenticated backend actions remain separate BASE-01 work. Real MetaMask prompts still require human acceptance; automated provider tests do not prove a live wallet flow.

## Frontend workspace

- `/`: trade drafts for user-signed Uniswap Sepolia or restricted-project SaucerSwap Hedera routes; six specialist role slots, evidence/audit views and independent decision/execution/prediction states.
- `/agents`: the six planned roles; live ENS identities, evaluations and scores are explicitly unavailable.
- `/history`: private history gated on future verified signed login; wallet connection alone does not grant access.

The shared header contains the MetaMask control at the top right. Entry requests Hedera Testnet (296); returning from an external chain change is explicit. Sepolia is a future same-chain swap target requiring its own approved execution integration; it is not in the entry-network chooser and no bridge is implemented.

Draft fields and view tabs work locally. Drafts are not submitted or persisted; investigations and execution remain disabled until live authenticated services and guards are connected. No runtime reports, prices, identities, transaction records or scores are fabricated.
