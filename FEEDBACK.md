# AURA — FEEDBACK.md

Mutable team progress tracker. The source of scope, ownership and acceptance criteria remains `IMPLEMENTATION.md`; coding rules remain `AGENTS.md`. Never edit the frozen baseline files during execution. This tracker is initially blank/TODO; nothing is claimed tested or complete.

## Kickoff record

- Approved baseline commit SHA: pending
- Shared foundation commit SHA: pending
- Joint baseline approval (WY / FY / Wendy): pending
- Role mapping confirmation: pending (WY = AI/integration, FY = ENS, Wendy = Web3)
- Kickoff date/time and working-hour checkpoints: pending
- Payments mandatory for competition? pending confirmation (P1 otherwise)
- Actual scaffold CLI version, Node/npm versions and installed skills: pending
- Shared contract version/approval: pending
- Release decision: NOT EVALUATED

## Task tracker

Status: TODO / IN_PROGRESS / BLOCKED / IN_REVIEW / DONE. DONE requires reviewed acceptance evidence. Record evidence and next action below; do not paste secrets. Check dependencies in IMPLEMENTATION.md before starting work.

| Task | Target | Owner | Priority | Status | Evidence / blocker |
|---|---|---|---|---|---|
| BASE-01 | D1 H0–2 | WY | P0 | IN_REVIEW | Root npm, RainbowKit wallet, config/MongoDB indexes, nonce/signature auth routes, service factory, health route, and CI frozen-file guard ready; live DB/auth/browser smoke pending env credentials. |
| SKILL-01 | D1 H0–1 | All (Wendy leads) | P0 | TODO | — |
| F-01 | D1 H0–2 | WY | P0 | IN_PROGRESS | Root build/lint/typecheck/tests pass; live MongoDB, OpenAI, Workflow sleep, and browser wallet login smoke pending credentials. |
| F-02 | D1 H0–2 | FY | P0 | TODO | — |
| F-03 | D1 H0–2 | Wendy | P0 | TODO | — |
| F-04 | D1 H0–2 | Wendy | P0 | TODO | — |
| F-05 | D1 H1–3 | WY/Wendy | P0 | TODO | — |
| BASE-02 | D1 H0–2 | All (WY leads) | P0 | IN_REVIEW | `src/shared/` Zod schemas, TS types, RFC 8785 canonical commitment helper, `AIService`/`ENSService`/`Web3Service` interfaces, `tests/fixtures/contracts.ts`, `docs/interfaces.md`, and contract tests ready for P2/P3 review. |
| ENS-01 | D1 H1–3 | FY | P0 | TODO | — |
| ENS-02 | D1 H2–5 | FY | P0 | TODO | — |
| ENS-03 | D1 H3–6 | FY | P0 | TODO | — |
| ENS-04 | D1 H5–8 | FY | P0 | TODO | — |
| ENS-05 | D1 H5–10 | FY | P0 | TODO | — |
| ENS-06 | D2 H0–3 | FY | P0 | TODO | — |
| AI-01 | D1 H2–4 | WY | P0 | TODO | — |
| AI-02 | D1 H3–6 | WY | P0 | TODO | — |
| AI-03 | D1 H5–8 | WY | P0 | TODO | — |
| AI-04 | D1 H6–9 | WY | P0 | TODO | — |
| AI-05 | D1 H7–D2 H2 | WY | P0 | TODO | — |
| AI-06 | D2 H0–4 | WY | P0 | TODO | — |
| WEB-01 | D1 H2–4 | Wendy | P0 | TODO | — |
| WEB-02 | D1 H3–6 | Wendy | P0 | TODO | — |
| WEB-03 | D1 H5–10 | Wendy | P0 | TODO | — |
| WEB-04 | D1 H7–D2 H3 | Wendy | P0 | TODO | — |
| WEB-05 | D1 H5–D2 H4 | Wendy | P0 | TODO | — |
| WEB-06 | D2 H2–5 | Wendy | P0 | TODO | — |
| INT-01 | D1 H8–10 | All (WY leads) | P0 | TODO | — |
| INT-02 | D2 H4–6 | All | P0 | TODO | — |
| AI-07 | D2 H5–7 | WY | P0 | TODO | — |
| REL-01 | D2 H7–10 | All | P0 | TODO | — |
| WEB-07 | After P0 | Wendy | P1 | TODO | — |

## Checkpoints

| Milestone | Status | Evidence / blocker |
|---|---|---|
| Day 1 H2 — foundation/feasibility/contracts | TODO | — |
| Day 1 H10 — first real integrated commitment | TODO | — |
| Day 2 H6 — both swaps, evaluation, feature freeze | TODO | — |
| Day 2 H10 — regression, deploy, release | TODO | — |

## Append-only work log

Copy the following template for each update. Keep entries grouped by task; coordinate shared tracker changes with WY. Use separate entries for different contributors to minimize merge conflicts.

```md
### YYYY-MM-DD — Owner — TASK-ID
- Status:
- Delivered / files:
- Tests run and results (PASS / FAIL / NOT RUN):
- Evidence / commit / PR / sanitized proof refs:
- Blocker / owner / next action:
- Contract change (none or approved decision):
- Next task:
```

## Release sign-off

- WY (AI, workflow, integration): pending
- FY (ENS identity and permissions): pending
- Wendy (Web3, guards and HCS): pending
- Deployment URL / CI / live evidence: pending
- Remaining mandatory blockers: not yet assessed
- Final decision: NOT EVALUATED (NO-GO if any mandatory integration remains unverified)

### 2026-12-05 — Person 1 (WY scope) — BASE-01 / F-01
- Status: IN_PROGRESS. User requested wallet foundation on `wy`; confirmed Node 22.23.4/npm 10.9.9 and baseline commit 22b8716. Joint team sign-off remains pending.
- Delivered / files: root Next.js `src/` layout and npm scripts; retained upstream license and dependency-free identity/Mirror transaction-ID helpers. Removed unused demo endpoints and wallet stacks.
- Dependency finding: npm rejects the original SDK 2.80.0 vs WalletConnect exact 2.79.0 peer, and Scaffold hooks require wagmi 2 while the starter uses 3.6.0. Removing these unused stacks is necessary to normalize the injected-only foundation without dependency bypasses.
- Tests: upstream TypeScript PASS before changes; root TypeScript and production build (including lint) PASS. Unit tests NOT RUN for this structural migration; wallet tests follow in the next change. Sandbox registry DNS failed; dependency download retried with approved network access.
- Contract change: none. No on-chain action, deployment or live wallet acceptance claimed.
- Next task: verify root foundation, then add and verify MetaMask connection UI.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 / F-01 wallet connection
- Status: IN_REVIEW for wallet UI; BASE-01/F-01 remain IN_PROGRESS for their broader scope.
- Delivered / files: `src/lib/wagmi.ts`, `src/components/Providers.tsx`, `src/components/ConnectWallet.tsx`, root layout/home/CSS; MetaMask-only injected connector, Sepolia/Hedera Testnet, account and actual chain display, unsupported-chain warning, missing-extension/rejected-request errors and disconnect. Test fixtures are confined to `tests/wallet.test.tsx`.
- Tests: lint PASS, strict TypeScript PASS, 5 tests PASS using actual wagmi connector/provider events (allowlist, missing extension, connection/switch/disconnect, rejection, external account/chain changes). Final production build PASS without missing-wallet-SDK warnings; HTTP smoke PASS (200; connection button, disconnected state and both testnet labels present) at http://localhost:3001. Visual browser smoke NOT RUN because the browser access host is unavailable. Injected connector is imported from the installed wagmi public entry point to avoid bundling optional unused connectors.
- Evidence: root normalization committed as 52f716e; wallet feature committed as bb0a904; wallet code uses installed wagmi 3.6.0/viem 2.39.0 APIs verified against package declarations and official injected-connector docs. No WalletConnect project ID or extra wallet SDK installed.
- Reproducible install: npm install created the root lockfile; fresh npm ci NOT RUN in this session.
- Live verification: NOT RUN with a real MetaMask extension; human approval and network switching remain acceptance steps. No signatures, transactions or deployment performed.
- Contract change: none.
- Next task: human wallet review, then secure signed login; other BASE-01/F-01 integrations remain pending.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 frontend / Hedera entry network
- Status: IN_PROGRESS. User explicitly requested a simple frontend for the implementation plan, top-right wallet placement and Hedera Testnet-only connection.
- User-directed scope refinement: entry connections request Hedera Testnet (296); external chain changes block application readiness until restored. Sepolia (11155111) stays configured solely for the future explicit user-approved same-chain Uniswap execution step. No bridge or cross-chain swap is introduced. This supersedes the baseline's general-purpose two-network connection selector without editing the frozen files.
- Delivered: connection network gate and negative tests; shared frontend follows in separate small commits.
- Checks: 6 wallet tests PASS, lint PASS, strict TypeScript PASS. Real MetaMask approval/network prompts NOT RUN.
- Contract change: none; no ENS/Web3 service implementation changed.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 frontend checkpoint
- Status: IN_REVIEW for the requested frontend; broader BASE-01/F-01 remain IN_PROGRESS.
- Delivered: shared navigation with top-right wallet/account menu; `/` trade-draft workspace, six role slots, evidence/audit tabs and independent policy/execution/prediction states; `/agents` planned roles with unavailable live identities/scores; `/history` signed-login gate. These are frontend integration surfaces only, with no ENS or Web3 adapter internals implemented.
- Commits before each next change: edb80fb (Hedera entry gate), 30e9852 (shared header WIP), a11f994 (investigation workspace WIP). Directory/history are the next checkpoint.
- Tests: 12 tests PASS across wallet, shell, draft/results interactions and directory/history; lint PASS and strict TypeScript PASS. Production build PASS; all three routes PASS HTTP 200 with expected content; all six home-page JavaScript assets PASS HTTP 200.
- Browser: local Chrome screenshot reviewed for the home/header; existing wallet observed on Hedera chain 296 and Evidence tab showed its honest empty state. No connection approval, signature or transaction was performed by the agent. Browser automation became intermittent while checking secondary routes; those pages still need full visual/mobile review.
- Functional limits: no live auth, quote, agent, ENS, history or execution service is connected; actions fail closed. Trade inputs are local drafts and clear on execution-network changes. No mock runtime data or false success state was introduced.
- Contract change: none. User-directed Hedera-only entry refinement is recorded above; immutable baseline files remain unchanged.
- Next: production/route checks, then wire secure signed login and real investigation services in their owner scopes.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 frontend verification
- Status: IN_REVIEW for the requested frontend; no broader MVP or live integration completion claimed.
- Commits: edb80fb (Hedera-only entry), 30e9852 (shared header WIP), a11f994 (investigation workspace WIP), 0473fe8 (Agents/History), e00944c (compact introduction/readability). Each code checkpoint was committed before starting the next.
- Checks PASS: 12 tests, lint, strict TypeScript, production build; `/`, `/agents`, `/history` HTTP 200 with expected content; six client script assets HTTP 200; frozen files match 22b8716.
- Preview: a stale development server returned HTTP 500 after production build; the project-local server was restarted and all route/asset checks passed. Updated preview runs at http://localhost:3000. Duplicate agent-owned port-3001 preview was stopped.
- Browser limit: initial desktop home/header and an existing real chain-296 wallet were observed, and the Evidence empty-state interaction was checked. Later native browser accessibility/capture became unreliable. Full final visual/mobile review and actual new MetaMask approval/network-rejection flows remain NOT RUN; automated provider tests do not replace that acceptance.
- Contract change: none. No signatures, network transactions, deployment or external messages were performed.
- Next: human frontend/network review; secure signed login and live investigation adapters.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 RainbowKit compatibility checkpoint
- Status: IN_PROGRESS. User requested RainbowKit and a direct commit after each small change.
- Scope: pin RainbowKit 2.2.11 and wagmi 2.19.5; migrate the existing wallet/readiness hooks to wagmi 2 APIs before changing the UI. Published RainbowKit peer metadata requires wagmi ^2.9.0, so keeping wagmi 3 would require an unsupported dependency bypass.
- Checks: 12 tests PASS, lint PASS, strict TypeScript PASS. Existing custom wallet UI is intentionally retained for this compatibility checkpoint; RainbowKit UI follows only after this change is committed.
- Contract change: none. MetaMask-only injected connection and the Hedera entry requirement remain in force. No transactions or deployment.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 RainbowKit UI
- Status: IN_REVIEW for the requested RainbowKit control. Compatibility checkpoint committed as 9c2c6db before starting this change.
- Delivered: RainbowKit `ConnectButton` and provider/theme/styles replace the custom dropdown; MetaMask-only injected custom-wallet metadata uses RainbowKit's exported types, without configuring WalletConnect/project IDs. Hedera Testnet is the sole supported entry chain and RainbowKit initial chain. Sepolia remains a future swap target outside this entry config. Icon copied from RainbowKit with its MIT notice.
- Tests: 7 focused tests PASS against actual RainbowKit dialogs (wallet allowlist, missing extension download, forced Hedera connection, account-modal disconnect, rejected connection/network requests, external account/network events). Full suite: 13 tests PASS; lint PASS; strict TypeScript PASS. Production/preview checks follow after this UI checkpoint is committed.
- Limits: live MetaMask prompts and final browser acceptance NOT RUN. No signing, transaction, deployment, service interface or frozen baseline change.
- Next: commit this small UI checkpoint, then run production/preview verification.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 RainbowKit bundling fix
- Status: IN_REVIEW. RainbowKit UI checkpoint a8bb82d was committed before this build fix.
- Finding: RainbowKit's connector barrel caused Webpack to resolve the unused Base wallet SDK, whose missing x402 peers failed the first production build; unused MetaMask SDK and WalletConnect QR implementations also produced optional-peer warnings.
- Delivered: `next.config.ts` excludes only those unconfigured SDK implementations from this injected-only application bundle. Revisit exclusions before adding connectors. TypeScript/lint/build checks are not disabled.
- Checks: production build PASS without missing-module warnings; all three pages generated. The actual MetaMask path remains wagmi's injected connector, covered by the 13-test suite recorded above.
- Contract change: none. Next: clean-lockfile install and local preview verification.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 RainbowKit verification
- Status: IN_REVIEW. Code committed separately before each next change: 9c2c6db (dependency/hooks), a8bb82d (RainbowKit UI), da3b090 (unused-SDK bundle fix).
- Checks PASS: 13 tests after a clean online `npm ci`, lint, strict TypeScript, production build without missing-module warnings. Online `npm ci` used the committed lockfile without legacy/force flags; npm emitted upstream transitive peer/deprecation warnings. The preliminary offline attempt failed only because a registry metadata cache entry was missing.
- Local preview: http://localhost:3000; home, Agents, History, MetaMask SVG and client JavaScript/CSS assets return HTTP 200. RainbowKit is client-mounted, so its button is verified in component/browser checks rather than required in initial server HTML.
- Browser: observed the RainbowKit account control and then its Connect MetaMask state in the top-right header; desktop screenshot reviewed. User interaction overlapped native automation, so full manual modal/approval acceptance remains NOT RUN by the agent. The seven wallet tests render real RainbowKit dialogs; no RPC/runtime fixture is imported by the app.
- Contract change: none. Frozen planning files match 22b8716. No signature, transaction, deployment or external message performed.
- Next: human RainbowKit approval/network review, then the separate signed-login milestone.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 wallet picker refinement
- Status: IN_PROGRESS. User explicitly requested RainbowKit `getDefaultConfig`, supplied a public WalletConnect project ID, a wallet list rather than a MetaMask-only picker, the label "Connect Wallet", and Hedera Testnet only. This supersedes the prior injected-only/no-project-ID restriction for this connection UI; immutable baseline files remain unchanged.
- First small change: rename the shared wallet button and related frontend text/tests. Wallet-list configuration follows only after this checkpoint is committed.
- Contract change: none; no mainnet, signature, transaction or deployment added.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 RainbowKit getDefaultConfig wallet list
- Status: IN_REVIEW for the `Connect Wallet` button and RainbowKit wallet-list configuration; broader BASE-01/F-01 auth/DB/CI work remains IN_PROGRESS.
- Delivered / files: `src/lib/wagmi.ts` (`getDefaultConfig` with `appName: "AURA"`, public WalletConnect `projectId: "10b9d36199b9dabd0d4a197c971f0603"`, `chains: [hederaTestnet]`, `wallets: [metaMaskWallet, rainbowWallet, walletConnectWallet]`, `ssr: true`), `src/components/Providers.tsx` (`WagmiProvider`, `QueryClientProvider`, `RainbowKitProvider` on Hedera Testnet), `src/components/ConnectWallet.tsx` (`ConnectButton` labeled `Connect Wallet`), `src/app/layout.tsx` (`@rainbow-me/rainbowkit/styles.css`), `next.config.ts`, `package.json` / `package-lock.json` (`cuer: "0.0.4"` override fixing `qr@0.7.2` `RangeError: invalid border=0` on QR render, and `pino: "10.0.0"` override for `@walletconnect/logger`), `.env.example`, `vitest.config.ts`, `tests/setup.ts` (including `sdk.isExtensionActive()` mock), `tests/wallet.test.tsx`, `README.md`.
- Evidence / commits: `ffff525` (`Connect Wallet` label), `be86a00` (RainbowKit `getDefaultConfig` wallet list, `cuer@0.0.4` QR fix, and test suite).
- Tests run and results: clean `npm ci` PASS; `npm run lint` PASS; `npm run typecheck` PASS; `npm test` PASS (4 files, 13 tests including all 7 `tests/wallet.test.tsx` tests covering project ID + chain 296 config, MetaMask/Rainbow/WalletConnect list, MetaMask QR render, Sepolia-to-Hedera switch + disconnect, rejection retry, and external chain/account events); `npm run build` PASS.
- Live / browser verification: `next start -p 3002` booted cleanly (server stopped after check); Chrome DevTools browser verification NOT RUN (`DevToolsActivePort` unavailable because Chrome remote debugging was not active). Real browser wallet extension approval and live WalletConnect pairing remain human acceptance steps.
- Contract change: none. Immutable baseline files match `22b8716`.
- Next task: human visual/wallet check in browser, then signed nonce login (`/api/auth/nonce`, `/api/auth/verify`, `/api/auth/logout`) and MongoDB foundation.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 visible Connect Wallet button
- Status: IN_REVIEW for `ConnectWallet` SSR/initial visibility fix.
- Finding: RainbowKit's built-in `ConnectButton` rendered `null` during SSR (`!ready`) and `opacity: 0; pointer-events: none` prior to mount, leaving `.wallet-control` empty in initial HTML and hidden until two client effects completed.
- Delivered / files: `src/components/ConnectWallet.tsx` (`ConnectButton.Custom` rendering a visible `.button.button-primary` `"Connect Wallet"` button immediately in the top-right `.header-wallet` slot, plus connected address and wrong-network buttons bound to RainbowKit's `openConnectModal`, `openAccountModal`, and `openChainModal`), `src/app/globals.css`, `tests/shell.test.tsx` (SSR markup check via `renderToString`).
- Evidence / commit: `e7712ff`.
- Tests run and results: `npm run lint` PASS; `npm run typecheck` PASS; `npm test` PASS (4 files, 14 tests); `npm run build` PASS (verified `<button ...>Connect Wallet</button>` present in `.next/server/app/index.html` header).
- Contract change: none. Frozen baseline files match `22b8716`.
- Next task: human browser review on `http://localhost:3000` (restart local dev/preview server if running an older build), then signed login.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 official RainbowKit ConnectButton
- Status: IN_REVIEW for standard RainbowKit `ConnectButton`.
- Delivered / files: `src/components/ConnectWallet.tsx` restored to RainbowKit's standard `<ConnectButton />` inside the top-right `.header-wallet` container (matching `https://rainbowkit.com/zh-CN/docs/installation`), `src/app/globals.css` (removed custom `ConnectButton.Custom` button classes), `tests/shell.test.tsx`.
- Evidence / note: `ConnectButton` renders client-side after hydration by design; a stale `.next` cache caused a transient `/_not-found` ENOENT on initial build before `rm -rf .next && npm run build` succeeded cleanly.
- Tests run and results: `npm run lint` PASS; `npm run typecheck` PASS; `npm test` PASS (4 files, 13 tests); clean `npm run build` PASS.
- Contract change: none. Frozen baseline files match `22b8716`.
- Next task: restart local dev/preview server if an older process is running, verify `<ConnectButton />` in the browser, then proceed to signed login.

### 2026-12-05 — Person 1 (WY scope) — BASE-01 & BASE-02 foundation complete (IN_REVIEW)
- Status: IN_REVIEW for `BASE-01` and `BASE-02` on `wy`.
- Delivered / files:
  - `BASE-02`: `src/shared/canonical.ts`, `src/shared/schemas.ts`, `src/shared/types.ts`, `src/shared/interfaces.ts`, `tests/fixtures/contracts.ts`, `tests/contracts/shared-contracts.test.ts`, `docs/interfaces.md`.
  - `BASE-01`: `src/lib/errors.ts`, `src/lib/config.ts`, `src/lib/mongodb.ts`, `src/lib/auth.ts`, `src/lib/services.ts`, `.env.example`, `src/app/api/auth/{nonce,verify,logout,session}/route.ts`, `src/app/api/health/route.ts`, `tests/unit/{config-mongodb,auth,services}.test.ts`, `docs/feasibility.md`, `.github/workflows/lint.yaml` (adds frozen-file diff check against `22b8716`).
- Evidence / commits: `3541a2c` (deps), `629331e` (BASE-02 shared contracts), `5a77199` (config + MongoDB), `1879fac` (auth routes + tests), `c29e2b8` (service factory + health route).
- Tests run and results: `npm run lint`, `npm run typecheck`, `npm test` (8 files, 24 tests), and clean `npm run build` PASS. Live MongoDB, OpenAI, Workflow, and browser wallet login smoke checks remain `NOT RUN` (awaiting runtime env credentials in `.env`).
- Contract change: initial `BASE-02` contract freeze (`SCHEMA_VERSION = "1.0.0"`) ready for P2/P3 sign-off.
- Next task: `F-01` live smoke once credentials are configured, P2/P3 review of `BASE-02`, and branching `fy` / `wendy` from shared foundation.
