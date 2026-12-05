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

Install/unlock the MetaMask browser extension, open the app and click **Connect MetaMask**. Approve the account request. Connection requires Hedera Testnet (296); MetaMask may ask to add or switch to it. External network changes require returning to Hedera Testnet. Sepolia remains configured for a future separate, explicitly approved same-chain swap step; there is no general Sepolia connection button. Disconnect clears the application connection.

Connection uses wagmi 3.6.0, viem 2.39.0 and one injected MetaMask connector. Automatic discovery of other wallets is disabled. Public RPC URLs are taken from viem's chain definitions unless overridden using `.env.example`. No API keys, funds or signing are required to test account connection.

`src/lib/wagmi.ts` owns connector/network configuration, `src/components/Providers.tsx` supplies React context, and `src/components/ConnectWallet.tsx` owns the interactive card. Tests use an isolated EIP-1193 provider under `tests/`; the application always uses the installed browser wallet.

This milestone establishes wallet connection only. Secure nonce/signature login and authenticated backend actions remain separate BASE-01 work. Manual extension approval, refresh/reconnect and both network prompts must still be reviewed in a real MetaMask browser before live acceptance is claimed.

## Frontend workspace

- `/`: trade drafts for user-signed Uniswap Sepolia or restricted-project SaucerSwap Hedera routes; six specialist role slots, evidence/audit views and independent decision/execution/prediction states.
- `/agents`: the six planned roles; live ENS identities, evaluations and scores are explicitly unavailable.
- `/history`: private history gated on future verified signed login; wallet connection alone does not grant access.

The shared header contains the MetaMask control at the top right. Entry requests Hedera Testnet (296); returning from an external chain change is explicit. Sepolia is a future same-chain swap target with its own approval and network switch, not an entry-network selector or bridge.

Draft fields and view tabs work locally. Drafts are not submitted or persisted; investigations and execution remain disabled until live authenticated services and guards are connected. No runtime reports, prices, identities, transaction records or scores are fabricated.
