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
npm run build
```

The Proof Wall demo routes, native WalletConnect/Reown connectors and unused contract tooling have been removed from the active application. The upstream implementation remains available at Git commit `0199b7d`; dependency-free identity and Mirror transaction-ID helpers are retained under `src/utils/scaffold-hbar/` for later reviewed integration. Their transaction lookups are not verified HCS proof and cannot authorize execution. No Hedera backend integration is claimed by this foundation.
