# AURA

Testnet wallet foundation adapted from the official Scaffold HBAR Hedera Native starter (`hedera-dev/scaffold-hbar`, `hedera-demo`). Upstream MIT notices remain in LICENCE.

```bash
nvm use
npm ci
npm run dev
```

Open http://localhost:3000. The application lives in `src/`; root npm scripts own the app. Read the immutable `AGENTS.md` and `IMPLEMENTATION.md` before changes, and use `FEEDBACK.md` for actual status. MetaMask browser extension is the only supported wallet; no WalletConnect project ID is required.

Development uses `.next-dev/`; production builds and `npm start` use `.next/`. You can run verification builds without overwriting the CSS and JavaScript served by `npm run dev`. Restart any older dev server once after pulling this configuration change.

For signed login and private history, copy `.env.example` to `.env.local` (keep it untracked), configure `MONGODB_URI`, `MONGODB_DATABASE`, a randomly generated `AUTH_SECRET` of at least 32 characters, and `APP_ORIGIN=http://localhost:3000`. Use the exact browser origin, including its port; deployed authentication requires HTTPS. Restart the server after environment changes. The database account must be able to create the documented collections/indexes and read/write auth records. No provider credentials are needed for lint, unit tests or build. Leave both execution flags false.

Connect on Hedera Testnet, open History, and click **Sign in with wallet**. Approve only the login message for your current wallet, this site's domain and chain 296. The browser verifies these bindings before asking for a signature. A verified signature creates an HTTP-only, expiring server session. **Sign out** revokes it; disconnecting while History is mounted also attempts revocation. Server routes must always check the session and filter by its owner; client connection state is never authorization. Missing database/auth configuration produces an unavailable error, not a simulated login.

```bash
npm run check
# Or run lint, typecheck, test and build individually.
```

The Proof Wall demo routes, original standalone wallet stack and unused contract tooling have been removed from the active application. The active wallet path uses wagmi's MetaMask-targeted injected connector. The upstream implementation remains available at Git commit `0199b7d`; dependency-free identity and Mirror transaction-ID helpers are retained under `src/utils/scaffold-hbar/` for later reviewed integration. Their transaction lookups are not verified HCS proof and cannot authorize execution. No Hedera backend integration is claimed by this foundation.

## Wallet connection

Click **Connect Wallet** in the top-right header to connect the MetaMask browser extension. The connected address, explicit Hedera Testnet/Sepolia selector and Disconnect action use actual wagmi state. Missing extensions and rejected requests show errors; no QR/relay fallback is configured.

The stack uses wagmi 2.19.5, viem 2.39.0 and `@tanstack/react-query`. `src/lib/wagmi.ts` configures only `injected({ target: "metaMask" })` with provider discovery disabled, and permits Hedera Testnet (296) and Sepolia (11155111). Public browser RPC overrides must use public endpoints; server credentials remain private. Tests exercise the real connector against a test-only EIP-1193 provider. Genuine browser wallet acceptance remains pending.

Signed login accepts Hedera Testnet and Sepolia. Each nonce, signature and session is bound to the selected chain; changing account or chain while signing rejects verification. A network switch hides the current private view until the new wallet/chain session matches. Login does not authorize execution.

## Frontend workspace

- `/`: trade drafts for user-signed Uniswap Sepolia or restricted-project SaucerSwap Hedera routes; six specialist role slots, evidence/audit views and independent decision/execution/prediction states.
- `/agents`: reads the six-role live ENS roster when configured; missing identities are shown as unavailable. Evaluation scores remain unimplemented.
- `/demo`: public unsigned analysis and wallet-authenticated investigation. The authenticated flow signs and verifies one Liquidity report through the merged ENS service before downstream synthesis; failed attribution withholds that report.
- `/history`: signed login/logout and paginated, owner-scoped MongoDB investigation status history, with distinct loading, empty and unavailable states.

The shared header contains the RainbowKit wallet control at the top right. Entry requests Hedera Testnet (296); returning from an external chain change is explicit. Sepolia is a future same-chain swap target requiring its own approved execution integration; it is not in the entry-network chooser and no bridge is implemented.

### Try the integrated Liquidity ENS report

Configure `ENS_PARENT_NAME=wendy123.eth`, `SEPOLIA_RPC_URL` and server-only `ENS_AGENT_KEYS_JSON` with a `liquidity` private key matching the full finalized address of `liquidity.wendy123.eth`. Never paste the key into chat or commit it. Wallet login also requires `MONGODB_URI`, `AUTH_SECRET` (at least 32 characters) and `APP_ORIGIN` matching the local app origin. Restart the server after updating its environment.

In `/demo`, connect your wallet, sign in, select Hedera Testnet and enter HBAR / HBAR (explicit wrapped-market context) or WHBAR / 0.0.15058. Select **Investigate + verify Liquidity identity**. The result shows unsigned, FAIL or VERIFIED attribution with public proof fields. Missing liquidity observations, lookup failure, signer mismatch or failed verification withhold the report. Public analysis buttons stay unsigned. One verified report does not imply economic PASS or execution authorization.

For the backend acceptance check without browser login:

```bash
AURA_LIVE_ENS_SMOKE=1 node --conditions=react-server --import tsx tests/manual/liquidity-ens-smoke.ts
```

This uses actual wrapped-HBAR Testnet observations and off-chain report signing. Acceptance requires the original report to verify and a changed summary to fail verification. It submits no transaction. Forecast signing, HCS, persistent investigation creation and the other five agent signatures remain separate integration work. Missing backend settings are NOT RUN, not a passing live test.

Home draft fields and view tabs work locally; those drafts are not submitted or persisted. The `/demo` analysis workflow reads real providers and supports the Liquidity ENS integration described above. Execution remains disabled. No runtime reports, prices, identities, transaction records or scores are fabricated.

## Building on the foundation

Keep UI in `src/app/` and `src/components/`; only call authenticated APIs for private data. Client helpers include `src/lib/wagmi.ts`, `wallet-session.ts` and `history-schema.ts`. Secret-dependent auth, MongoDB, configuration, history reads and the service factory are marked `server-only`. Server API routes use Node.js.

Owners add implementations under `src/modules/ai/` (WY), `src/modules/ens/` and `src/modules/web3/` according to the team ownership baseline; WY adds durable orchestration under `src/workflows/`. Use `src/shared/interfaces.ts` and inject services through `src/lib/services.ts`. The service factory now constructs the merged ENS adapter when configured; unconfigured adapters throw unavailable errors. The internal LangGraph analysis runs independently of the still-unimplemented shared AIService adapter. OpenAI inference, an evaluated pretrained model, durable forecast Workflow, HCS and guarded swap execution are not established by these read-only analyses or the Liquidity report signature. Supplying credentials alone does not prove live acceptance.

`GET /api/investigations` accepts `limit` (1–50, default 20) and an opaque `cursor`. It derives the wallet owner from the session and rejects owner filters. Each record must contain top-level `userAddress` (lowercase), `investigationId`, UTC ISO `createdAt`, `network`, `investigationState`, `executionState` and `predictionState`. A future investigation writer must create those fields from actual server state before scheduling work. Reads project only the six public summary fields; never add private forecasts, signatures or salts to this DTO. There is no persistent investigation writer or seeded history yet; running token analysis does not create a history record.

`npm run check` verifies the frozen baseline, lint/module boundaries, strict types, unit/contract tests and production build; CI runs `npm ci` then the same check. Tests block fetch by default before SDK initialization and keep fixtures under `tests/`. SDK warnings about blocked remote configuration can appear in wallet tests; they are not live integration evidence. ESLint blocks static fixture imports, direct ENS/Web3 dependencies and known server imports in components; Next's `server-only` check also protects client bundle boundaries.

The health endpoint reports configuration presence only, explicitly labeled `CONFIGURATION_ONLY` / `NOT_PERFORMED`. It does not test providers, establish LIVE provenance or grant execution rights. Shared contracts are drafts awaiting owner review; see `docs/interfaces.md` before implementing signature or execution-sensitive behavior. Live feasibility and full MVP release remain blocked as recorded in `FEEDBACK.md`.
