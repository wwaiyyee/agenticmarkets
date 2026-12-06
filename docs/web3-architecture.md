# AURA Web3 / Hedera architecture and verification status

Owner: FY (Web3 / Hedera, branch `fy`). Status as of 2026-12-06 (commit `b2c0763`).

This page shows how the Web3 components connect, and which parts are proven on a live testnet, which are only unit-tested, and which are not built yet. Evidence and test commands are in `FEEDBACK.md` and `docs/web3-handover.md`. This is a status map, not a release sign-off. The full MVP remains NO-GO until every mandatory lane is verified live through the app.

## Status legend

| Mark | Meaning |
| --- | --- |
| ✅ **LIVE** | Exercised against a real testnet or database, with recorded evidence |
| 🧪 **UNIT** | Built and covered by automated tests with test inputs; never run live through this code path |
| ⛔ **MISSING** | Not built, or built but not connected |

In the diagrams, green means LIVE, amber means UNIT, and grey dashed means MISSING. Each box also carries the mark in its text.

## 1. System context: where the Web3 part sits

```mermaid
flowchart LR
  classDef live fill:#d9f2d9,stroke:#2e7d32,color:#1b3d1b
  classDef unit fill:#fff1cc,stroke:#b7791f,color:#4a3405
  classDef missing fill:#eeeeee,stroke:#888888,stroke-dasharray:5 4,color:#444444
  classDef ext fill:#e3ecfa,stroke:#3b5b92,color:#1d2f52

  UI["Browser UI + MetaMask<br/>⛔ swap / quote / proof UI not built"]:::missing
  API["API routes: quote, audit, execution<br/>⛔ not built"]:::missing
  WF["P1 workflows + AI policy<br/>(WY; not FY scope)"]:::missing
  FACT["src/lib/services.ts factory (WY)<br/>⛔ still uses unconfiguredWeb3Service"]:::missing
  SVC["Web3Service adapter<br/>src/modules/web3/service.ts<br/>🧪 UNIT"]:::unit

  subgraph LANES["FY modules: src/modules/web3"]
    HCS["HCS audit + commitment lane<br/>✅ topic live · 🧪 app layer"]:::unit
    SAU["SaucerSwap autonomous lane<br/>✅ quote live · 🧪 build/receipt · ⛔ executor"]:::unit
    UNI["Uniswap user-signed lane<br/>✅ quote/decode/swap/receipt live (smoke)"]:::live
    QS["Quote store<br/>🧪 UNIT"]:::unit
  end

  MONGO[("MongoDB<br/>✅ reachable · reservation recovery live")]:::live
  HED["Hedera Testnet<br/>consensus nodes + mirror node"]:::ext
  SEP["Ethereum Sepolia RPC<br/>+ Uniswap Trading API"]:::ext

  UI --> API --> FACT --> SVC
  WF --> FACT
  SVC --> HCS
  SVC --> SAU
  SVC --> UNI
  SVC --> QS
  HCS --> MONGO
  SAU --> MONGO
  QS --> MONGO
  HCS --> HED
  SAU --> HED
  UNI --> SEP
```

**Key point:** every Web3 lane exists as a tested module, but the application does not call any of them yet. The factory in `src/lib/services.ts` (owned by WY) still returns `unconfiguredWeb3Service`. No API route or UI imports `src/modules/web3`. Connecting them is the main remaining integration step (section 6).

## 2. HCS audit and prediction-commitment lane (WEB-01 / WEB-02)

```mermaid
flowchart TB
  classDef live fill:#d9f2d9,stroke:#2e7d32,color:#1b3d1b
  classDef unit fill:#fff1cc,stroke:#b7791f,color:#4a3405
  classDef missing fill:#eeeeee,stroke:#888888,stroke-dasharray:5 4,color:#444444
  classDef ext fill:#e3ecfa,stroke:#3b5b92,color:#1d2f52

  subgraph SETUP["One-time setup (scripts/hedera)"]
    PRE["preflight.mjs<br/>✅ LIVE"]:::live
    SIG["verify-signer.mjs<br/>✅ LIVE: CURRENT_KEY_MATCH"]:::live
    PLAN["setup-plan.mjs + setup-journal.mjs<br/>✅ LIVE"]:::live
    SETUPCLI["hcs-setup.mjs --apply / --reconcile<br/>✅ LIVE: topic + message VERIFIED"]:::live
  end

  subgraph APP["Application layer (src/modules/web3)"]
    COMMIT["commitment.ts<br/>commit by hash, reveal after window<br/>🧪 UNIT"]:::unit
    EVENTS["hedera/events.ts<br/>canonical public event v1<br/>🧪 UNIT"]:::unit
    PUB["hedera/publisher.ts<br/>reserve-first outbox, bounded re-reads<br/>🧪 UNIT"]:::unit
    SUBM["hedera/submitter.ts<br/>single-chunk SDK message, 0.05 HBAR cap<br/>🧪 UNIT"]:::unit
    MIRROR["hedera/mirror.ts<br/>exact message proof<br/>✅ LIVE (used by setup)"]:::live
    ASTORE["hedera/audit-store.ts<br/>audit_events<br/>🧪 UNIT"]:::unit
    PSTORE["prediction-store.ts<br/>predictions, private salt<br/>🧪 UNIT"]:::unit
  end

  TOPIC[("HCS topic 0.0.11750180<br/>✅ restricted, seq 1 verified")]:::live
  MN["Testnet mirror node"]:::ext
  DB[("MongoDB")]:::live
  ENS["ENS-signed forecast (P2)<br/>⛔ not available yet"]:::missing

  PRE --> SIG --> PLAN --> SETUPCLI --> TOPIC
  SETUPCLI --> MIRROR
  ENS -.-> COMMIT
  COMMIT --> PSTORE --> DB
  COMMIT --> PUB
  PUB --> EVENTS
  PUB --> ASTORE --> DB
  PUB --> SUBM --> TOPIC
  PUB --> MIRROR --> MN
  TOPIC --> MN
```

| Component | Status | Evidence / gap |
| --- | --- | --- |
| Restricted topic + setup message (`scripts/hedera/*`) | ✅ LIVE | Topic `0.0.11750180`; create tx `0.0.11749638@1796496756.321986529`; message tx `0.0.11749638@1796497585.776220649`, sequence 1, consensus `1796497591.959407432`; reconcile VERIFIED |
| Mirror proof verifier (`hedera/mirror.ts`) | ✅ LIVE | Verified the setup message's exact bytes, topic, payer and timestamp |
| Audit payer account `0.0.11749638` | ✅ LIVE | Native ECDSA, `CURRENT_KEY_MATCH` |
| Event encoder, outbox publisher, SDK submitter | 🧪 UNIT | No application event published yet. A test event would be fake audit evidence, so the first real one is INT-01 |
| Audit and prediction MongoDB stores | 🧪 UNIT | Fake-collection tests only; not exercised against the live database |
| Commit / reveal service (WEB-02) | 🧪 UNIT | Needs a real ENS-signed forecast (P2) and the app connection. ENS signature check stays `null` for P1 |

## 3. SaucerSwap autonomous lane (WEB-04 / WEB-05, Hedera Testnet)

```mermaid
flowchart TB
  classDef live fill:#d9f2d9,stroke:#2e7d32,color:#1b3d1b
  classDef unit fill:#fff1cc,stroke:#b7791f,color:#4a3405
  classDef missing fill:#eeeeee,stroke:#888888,stroke-dasharray:5 4,color:#444444
  classDef ext fill:#e3ecfa,stroke:#3b5b92,color:#1d2f52

  CFG["saucerswap/config.ts<br/>verified Testnet allowlist<br/>✅ LIVE checked on mirror"]:::live
  QUOTE["saucerswap/quote.ts<br/>router vs reserve cross-check<br/>✅ LIVE read-only quote"]:::live
  GUARD["guard.ts<br/>flags, kill switch, caps,<br/>quote + audit binding<br/>🧪 UNIT"]:::unit
  BUDGET["Daily budget reservation<br/>⛔ deferred by FY"]:::missing
  BUILD["saucerswap/build.ts<br/>unsigned ContractExecute<br/>🧪 UNIT · gas not set"]:::unit
  RES["saucerswap/reservation-store.ts<br/>executions<br/>✅ LIVE recovery test"]:::live
  EXEC["Executor: sign + submit + reconcile<br/>(executeAgentSwap)<br/>⛔ not built"]:::missing
  RCPT["saucerswap/receipt.ts<br/>mirror receipt reconciliation<br/>🧪 UNIT"]:::unit

  TRADER["Trading account 0.0.11755482<br/>✅ separate, ECDSA, SAUCE associated"]:::live
  ROUTER["SaucerSwap V1 router 0.0.19264<br/>pair 0.0.2656382"]:::ext
  MN["Testnet mirror node"]:::ext

  CFG --> QUOTE --> GUARD
  BUDGET -.-> EXEC
  GUARD --> BUILD --> EXEC
  EXEC --> RES
  EXEC -.-> ROUTER
  TRADER -.-> EXEC
  RES --> RCPT --> MN
  QUOTE --> MN
```

| Component | Status | Evidence / gap |
| --- | --- | --- |
| Allowlist (router `0.0.19264`, factory `0.0.9959`, WHBAR `0.0.15058`, SAUCE `0.0.1183558`) | ✅ LIVE | Contracts and tokens confirmed on the Testnet mirror |
| Read-only quote | ✅ LIVE | 1 HBAR → 55,689,035 raw SAUCE; pair `0.0.2656382` |
| Trading account `0.0.11755482` | ✅ LIVE | Separate from the audit payer; key matches; SAUCE associated |
| Reservation store | ✅ LIVE | Opt-in MongoDB test: concurrent claim, recovery after reconnect, conflict rejection |
| Autonomous guard | 🧪 UNIT | 5 HBAR / 100 bps caps, allowlists, quote and audit binding |
| Unsigned swap builder | 🧪 UNIT | **Known gap:** no gas limit or max transaction fee is set on the `ContractExecuteTransaction`. Both are needed before any live submission |
| Receipt reconciliation | 🧪 UNIT | Not yet run against an AURA-executed swap |
| Executor (`executeAgentSwap`) | ⛔ MISSING | Sign, submit, persist reference, reconcile unknown outcomes: not built |
| Daily budget (20 HBAR / UTC day) | ⛔ MISSING | Deferred by FY. Required by the plan before autonomous execution is enabled |

FY made two manual SaucerSwap swaps in the SaucerSwap web app, from the audit account and from the trading account. They are wallet swaps outside AURA and are **not** evidence for this lane.

## 4. Uniswap user-signed lane (F-03 / WEB-03, Ethereum Sepolia)

```mermaid
flowchart TB
  classDef live fill:#d9f2d9,stroke:#2e7d32,color:#1b3d1b
  classDef unit fill:#fff1cc,stroke:#b7791f,color:#4a3405
  classDef missing fill:#eeeeee,stroke:#888888,stroke-dasharray:5 4,color:#444444
  classDef ext fill:#e3ecfa,stroke:#3b5b92,color:#1d2f52

  UCFG["uniswap/config.ts<br/>Universal Router 2.1.2, USDC, WETH<br/>✅ LIVE checked by RPC"]:::live
  UQ["uniswap/quote.ts<br/>CLASSIC quote, native ETH only<br/>✅ LIVE"]:::live
  QSTORE["quote-store.ts<br/>quote + provider quote, digest-bound<br/>🧪 UNIT"]:::unit
  UG["uniswap/guard.ts<br/>session wallet, caps, quote + audit<br/>🧪 UNIT"]:::unit
  BLD["prepare.ts: buildCheckedUniswapSwap<br/>/swap, deadline tightening<br/>✅ LIVE (smoke)"]:::live
  DEC["router-actions.ts<br/>strict decoder: V4 or V3 shape<br/>✅ LIVE (smoke)"]:::live
  PREP["prepare.ts: prepareUniswapSwap<br/>guard + builder<br/>🧪 UNIT"]:::unit
  MM["MetaMask signing in browser<br/>⛔ not built"]:::missing
  URC["uniswap/receipt.ts<br/>canonical block, 2 confirmations,<br/>net USDC ≥ minOut<br/>✅ LIVE (smoke)"]:::live
  STORE2["Intent + prepared-calldata storage<br/>⛔ contract notes 5–7"]:::missing

  API2["Uniswap Trading API"]:::ext
  SEPOLIA["Sepolia: Universal Router<br/>0x7E4f…43f3"]:::ext

  UCFG --> UQ --> QSTORE
  UQ --> API2
  QSTORE --> UG --> PREP
  PREP --> BLD --> DEC
  BLD --> API2
  PREP --> MM --> SEPOLIA
  STORE2 -.-> PREP
  STORE2 -.-> URC
  SEPOLIA --> URC
```

| Component | Status | Evidence / gap |
| --- | --- | --- |
| Allowlist (router, Permit2, USDC 6 decimals, WETH 18 decimals) | ✅ LIVE | Bytecode and token metadata read from the Sepolia RPC |
| Quote | ✅ LIVE | 0.001 ETH → about 46.76 USDC, CLASSIC route, no permit needed |
| Strict decoder + deadline tightening | ✅ LIVE | Accepted the real v3 route; Trading API deadline shortened to 5 minutes |
| Checked builder | ✅ LIVE | Exercised by the prepare simulation and by the operator smoke swap |
| Real swap + receipt verifier | ✅ LIVE (operator smoke) | Tx `0xf1f1a838367ada6248ff08a721287caef7b7bb38b2fb9abbaaf4c2a4f1b5fbe0`, block 12279882, 46.760284 USDC received, verifier CONFIRMED and matched by an independent RPC read |
| User-lane guard + `prepareUniswapSwap` | 🧪 UNIT | Needs a real audited decision, a stored intent and the signed-in session wallet |
| Quote store | 🧪 UNIT | Fake-collection tests; not yet written to the live database |
| MetaMask signing through the app | ⛔ MISSING | UI and route not built |
| Intent and prepared-calldata storage, session binding | ⛔ MISSING | Shared-contract decisions for WY (FEEDBACK notes 5–7) |

**Important limit:** the live swap was an **operator smoke test** that FY approved directly, signed with FY's dev key, and run outside the app. It was **not** authorized by an AURA policy decision with an HCS audit record. It proves the provider integration and the verification code, not the AURA authorization path. **WEB-03 acceptance is still open.**

## 5. Request flow once connected (target design)

This sequence is the intended end-to-end user-signed flow. Steps marked ⛔ do not exist yet.

```mermaid
sequenceDiagram
  autonumber
  participant U as User + MetaMask
  participant R as API route ⛔
  participant W as Web3Service
  participant Q as Quote store
  participant H as HCS lane
  participant T as Uniswap API
  participant S as Sepolia

  U->>R: request quote (signed-in session)
  R->>W: getQuote(TradeRequest)
  W->>T: /quote
  W->>Q: save quote + provider quote
  W-->>U: SwapQuote (LIVE, expires in 30 s)
  Note over R,H: P1 workflow: agents → policy decision ⛔
  R->>W: recordDecision(decision)
  W->>H: publish DECISION_FINALIZED, verify on mirror
  R->>W: prepareUserSwap(intent, session) ⛔ notes 5–7
  W->>Q: load quote + provider quote
  W->>T: /swap, then strict decode + deadline tightening
  W-->>U: UnsignedTransaction
  U->>S: sign and broadcast in MetaMask ⛔ UI
  R->>W: verifyTransaction(sepolia, txHash, intentId) ⛔ wiring
  W->>S: receipt, canonical block, net output check
  W-->>U: ExecutionReceipt (CONFIRMED / REVERTED / UNKNOWN)
```

## 6. What is not verified yet, and who unblocks it

| Gap | Blocks | Owner |
| --- | --- | --- |
| Web3Service not in the app factory; no quote, audit or execution routes; no UI | Every lane in the running app | WY (factory, routes), FY (route handlers once contracts agreed) |
| Contract notes 5–7: session wallet for `prepareUserSwap`, intent storage, prepared-calldata persistence | Uniswap prepare and verify through the app | WY + affected owners |
| No real policy decision or HCS DECISION_FINALIZED event | Both guards; WEB-03 and WEB-05 acceptance | P1 (INT-01) |
| No ENS-signed forecast | Live WEB-02 commit/reveal | P2 |
| SaucerSwap executor not built; builder lacks gas and fee limits | Live autonomous swap | FY |
| Daily budget reservation deferred | Enabling autonomous execution | FY (deferred) |
| App HCS publisher, audit, prediction and quote stores never run live | Live audit trail | FY, at INT-01 |
| MetaMask signing flow | WEB-03 acceptance | WY / FY UI |
| `next build` / `next dev` not run (they rewrite the frozen `AGENTS.md`) | Deployment evidence | Team baseline decision |

## 7. Safety properties already in place

- **Testnet only.** Hedera Testnet (296) and Ethereum Sepolia (11155111) are fixed in code; no mainnet IDs exist.
- **Separate keys.** The HCS audit payer `0.0.11749638` is separate from the autonomous trading account `0.0.11755482`; the factory rejects equal IDs. User swaps are signed by the user's wallet, never by a server key in the app path.
- **Fail closed.** Guards report every violated rule, and missing evidence is a violation. Receipt checks return UNKNOWN rather than success when evidence is incomplete.
- **No duplicate paid actions.** HCS and swap attempts record their transaction ID before signing. Uncertain outcomes are reconciled by ID, never resubmitted.
- **Strict decoding.** Router calldata must re-encode byte for byte. Only reviewed command shapes are accepted, and the deadline is never extended.
- **No fake evidence.** Test inputs live under `tests/` and are labelled. No smoke HCS event was published, and the operator smoke swap is recorded as such.
- **Secrets.** Keys, the RPC URL and the API key stay in the ignored `.env.local`, and errors never echo them. Execution flags default to off.

## 8. Re-running the live checks

Run these from the repository root with Node 22. All are opt-in and skipped in CI.

| Check | Command | Cost |
| --- | --- | --- |
| HCS setup reconcile | `node scripts/hedera/hcs-setup.mjs --reconcile` | Free, read-only |
| Signer check | `node --env-file=.env.local scripts/hedera/verify-signer.mjs` | Free, read-only |
| SaucerSwap quote | `AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/saucerswap-quote.live.test.ts` | Free, read-only |
| Uniswap quote | `AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-quote.live.test.ts` | Free, read-only |
| Uniswap prepare + simulation | `AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-prepare-simulation.live.test.ts` | Free, no signing |
| MongoDB reservation recovery | `AURA_MONGO_RESERVATION_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/mongodb-reservation.live.test.ts` | Creates and removes a temporary collection |
| Uniswap operator smoke swap | See `tests/live/uniswap-swap.live.test.ts` | **Spends testnet ETH.** Needs explicit approval; the existing journal blocks a repeat |
