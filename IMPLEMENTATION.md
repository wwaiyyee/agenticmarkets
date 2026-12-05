# AURA — Implementation Plan

**AI Financial Decision Accountability Network**  
Status: final kickoff candidate (Scaffold HBAR + npm + MetaMask); freeze only after joint team approval; implementation not yet verified  
Planning baseline: 2026-12-05 | Target: two development days from kickoff  
Companion: [AGENTS.md](AGENTS.md) | Integration lead: Person 1 (WY)

## 0. Frozen baseline — mandatory for every contributor and coding agent

**Do not modify, rename, delete, regenerate, format or overwrite `IMPLEMENTATION.md` or `AGENTS.md` during implementation.** Both files are read-only policy and scope baselines after the kickoff commit, including when a skill or coding agent proposes a different plan. All progress, status changes, blockers, evidence and approved implementation decisions go in `FEEDBACK.md` (or supporting evidence docs); never update the baseline task table. The team may supply a replacement baseline outside the implementation workflow only by explicit joint decision. If instructions conflict, record the conflict and stop the affected task; do not silently alter these files or reduce P0.

WY must protect `main` and establish a CI check against the frozen baseline (for example, compare the two files to their blobs at the agreed kickoff commit SHA). All PRs must preserve both files; do not bypass the check. Task rows below are initial assignments, not a mutable status tracker.

## 1. Objective and scope

Build a single full-stack Next.js application that investigates a proposed DeFi trade using six AI agents, resolves their ENS identities, records signed predictions and decisions through Hedera Consensus Service (HCS), executes only eligible testnet swaps, and evaluates committed predictions against observable outcomes. AURA demonstrates accountability, not a guarantee of investment safety or profitable trades.

**P0 (release-blocking):** real wallet authentication, six-agent graph, real ENSv2 identities and scoped permissions, structured evidence, deterministic policy, signed market prediction, HCS commitment/reveal, guarded Uniswap user-signed swap on Ethereum Sepolia, guarded SaucerSwap autonomous swap on Hedera Testnet using the project's own funds, independent delayed evaluation and Brier score, three minimal UI pages, Vercel deployment, reproducible evidence and negative tests.

**P1 (only after P0):** real agent revenue/cost payments and profitability ledger, additional prediction types, advanced simulation/calibration, UI polish. If competition rules require payments, treat them as an additional release requirement and record that decision in `FEEDBACK.md` at kickoff; do not edit the frozen baseline. A self-transfer or testnet balance is not evidence of profit. No sponsor eligibility is assumed.

**Real-only application:** Every visible functional component must use real application state and verified provider data, including wallet, agent reports, ENS names/signatures, market prices, quotes, policy outcomes, HCS receipts, swaps, prediction scores and history. No hardcoded results, sample cards, fake charts, fabricated IDs, placeholder success states, mock adapters, silent fallbacks, or scripted demo outcomes in application/runtime code. Missing data produces an honest loading, empty, unavailable, error or blocked state; no fabricated default values. Deterministic policy constants, protocol identifiers, configured allowlists, static UI labels and test-only fixtures are legitimate; dynamic financial/identity/audit results are not constants. Test fixtures are isolated under `tests/`, never imported by runtime code or deployed as a demo. Tests alone cannot satisfy live acceptance.

**Out of scope:** mainnet, custody of user private keys or user funds, bridges/cross-chain swaps, custom trading smart contracts, decentralized AI inference, production security claims, extra dashboards, custom ENS contracts unless essential. No separate frontend developer or separate microservice.

## 2. Ownership and decision rights

| Owner | Responsibility | Primary paths | GitHub branch |
|---|---|---|---|
| WY — Person 1 (experienced) | AI, graph, policy, predictions, evaluation, workflow, shared foundation and integration lead | `src/modules/ai/`, `src/workflows/`, investigation API and result UI | `wy` |
| FY — Person 2 (beginner) | ENS only: parent/subnames, records, permission isolation, EIP-712 signing and identity verification | `src/modules/ens/`, `scripts/ens/`, agents API and `/agents` | `fy` |
| Wendy — Person 3 (experienced) | Uniswap and all Hedera: quotes, swap builders, guarded execution, HCS, mirror, commitments, receipts and optional payments | `src/modules/web3/`, `scripts/hedera/`, quote/audit/execution APIs and UI | `wendy` |
| All | Shared contracts, tests, review, documentation and final demo | `src/shared/`, `tests/fixtures/`, `docs/` | `wy`, `fy`, `wendy` via reviewed PRs to `main` |

Branch names refer to actual Git branches on GitHub, not modules. Use exact lowercase names `wy`, `fy`, `wendy`; `main` is the protected integration/release branch. Working assignment assumes the names were listed in Person 1/2/3 order; confirm this at kickoff in `FEEDBACK.md` before writes. If the mapping differs, stop affected work and obtain a replacement baseline from the team outside implementation. Each developer creates or checks out their branch from the same foundation commit, pushes only their own branch and opens small reviewed PRs. WY merges approved PRs to `main`; sync frequently without rewriting shared history. No direct main pushes or force pushes.

Person 1 integrates via service interfaces; Person 2 and Person 3 never import each other's module. Person 2 is not assigned Hedera or DEX work. Person 3 owns persistence of commitments and audit events; Person 1 owns evaluation logic and scheduling. Person 2 owns historical signature verification; Person 1 coordinates it during reveal. Person 1 owns the root layout, wallet/auth scaffold and service factory; owners integrate their own components. Person 1 coordinates shared file edits; schema and public interface changes require agreement from all affected owners (all three for cross-module changes).

## 3. Architecture and technology

One repository, one Vercel project, Node.js server runtime for DB, crypto, blockchain SDK and model calls. Next.js App Router/Route Handlers, TypeScript strict mode, npm exclusively, Tailwind + shadcn/ui, wagmi/viem with MetaMask as the sole user-facing wallet (injected browser connector), Zod, MongoDB Atlas (native driver), LangGraph.js + OpenAI, Vercel Workflow, ENSv2, Uniswap Trading API, Hedera SDK + SaucerSwap, SHA-256, canonical JSON and EIP-712. Pin compatible versions in the lockfile only after Day 1 smoke checks; no invented version numbers.

```mermaid
flowchart TD
  U[User wallet / Next.js UI] --> API[Authenticated API + MongoDB request]
  API --> W[Vercel investigation workflow]
  W --> AI[Person 1: LangGraph orchestrator]
  AI --> ENS[Person 2: ENSService]
  ENS --> ID[ENSv2 Sepolia identity and signing]
  AI --> PAR[Market / Security / Liquidity agents]
  PAR --> Q[Person 3: Web3Service quotes]
  PAR --> SIGN[Validate and sign reports]
  SIGN --> COM[Person 3: HCS prediction commitment]
  COM --> RED[Red-team / Simulation / Decision]
  RED --> POL[Deterministic policy]
  POL --> AUD[HCS decision record]
  AUD --> G{Eligible execution?}
  G -->|User signed| UNI[Uniswap Sepolia]
  G -->|Agent authorized| SAU[SaucerSwap Hedera Testnet]
  G -->|Reject / Review / Error| STOP[No swap]
  UNI --> RC[Verify and record receipt]
  SAU --> RC
  COM --> EVAL[Independent durable evaluation workflow]
  EVAL --> WAIT[Wait for fixed outcome deadline]
  WAIT --> REV[Reveal / verify HCS and historical ENS]
  REV --> SCORE[Observe outcome / Brier score]
  SCORE --> PUB[Persist and anchor evaluation]
  RC --> UI[Report / History]
  STOP --> UI
  PUB --> UI
```

External data is untrusted. AI agents may use read-only tools, never transaction signing or arbitrary shell/HTTP tools. No LLM can override the deterministic policy, select an unapproved target, or mint an execution intent. ENS and HCS are separate networks; no bridge is required. ENS establishes a name-to-key mapping, not agent competence. HCS records ordered timestamped commitments; it does not prove that forecasts are true. MongoDB holds application state and private payloads; it is not an immutable audit authority.

## 4. Day 1 foundation and feasibility gate

### Required Hedera coding-agent skills (SKILL-01; Wendy owns, all three install)

Before Hedera implementation, install the official Hedera skills from the repository root in each contributor's Codex environment:

```bash
npx skills add hedera-dev/hedera-skills -a codex
```

Review the upstream source at https://github.com/hedera-dev/hedera-skills before installation; select relevant skills (especially HCS, HTS, Agent Kit when needed, and hackathon validation if applicable). Confirm the installed skills are discoverable by Codex (restart/reload if required), record selected names, revision/version if available, and actual installation evidence in `FEEDBACK.md`. Inspect generated files and keep this install as an atomic setup commit if repository files change. Never let the installer or skills overwrite the frozen Markdown files; use isolated installation/staging and review changes first. Skills are development guidance, not proof of working integration; verify the installed SDK and real testnet calls. FY installs for team consistency but does not implement Hedera. Wendy owns troubleshooting; if installation fails, log BLOCKED and continue unrelated tasks. No skill may override the plan, expose secrets, or authorize spending.

Run these checks **before** committing to adapter details. Person 1 records results in `docs/feasibility.md` (status, timestamp, version, sanitized command/output, blocker, owner and next action).

| ID | Owner | Required live smoke check |
|---|---|---|
| F-01 | P1 | Node/npm/Next/Workflow compatibility; local and preview build; durable short sleep/resume; MongoDB connectivity; OpenAI structured output call; MetaMask connection/disconnection, Sepolia and Hedera Testnet switching, and signed login. |
| F-02 | P2 | Current ENSv2 Sepolia deployment and registration method; available parent name; funded test account; create and resolve one child; confirm resolver isolation and historical resolution support. |
| F-03 | P3 | Uniswap API credential, Sepolia chain support, funded wallet, one liquid supported pair, classic same-chain quote and transaction construction; verify router/ABI. |
| F-04 | P3 | Hedera testnet account and test HBAR; HCS topic submit + mirror read with timestamp; current SaucerSwap router, token IDs, balances/association, quote and liquidity; fund separate trade signer. |
| F-05 | P1 + P3 | Choose a price source and exact observation rules that can reproduce a prediction on the selected pair; verify historical or block-addressable data and sufficient granularity. |

If any check fails, raise a BLOCKED task immediately and time-box initial troubleshooting to 30 minutes before escalating to the integration lead. Continue independent implementation and test-only fixtures; unavailable runtime paths must fail closed. Try only documented testnet alternatives within the chosen protocol; no mainnet, unrelated DEX, fake data or simulated release lane. Any unresolved mandatory live integration is NO-GO for the full MVP.

### Scaffold specification (P1 leads)

Start BASE-01 from the official Scaffold HBAR Hedera Native (`hedera-demo`) template, Next.js frontend, no Solidity framework, Hedera Testnet and npm. Source: https://docs.hedera.com/solutions/tools/scaffold-hbar. Generate in a separate fresh directory, never over the existing Git checkout or frozen docs. Review the source, licenses, generated scripts, agent instructions, secret handling, and dependencies before importing. Use the Node 22 version required by the actual generated package manifest. Install Hedera skills separately per SKILL-01. Preserve useful working wallet/RPC/Mirror Node/HCS utilities; test them with actual providers before claiming reuse. Do not assume a scaffold demo is already AURA or that it includes ENS, Uniswap, SaucerSwap, AI or verified auth. Do not regenerate via create-next-app.

The initial scaffold may use a workspace. Normalize it to the single root Next.js application and `src/` layout below before freezing interfaces and branching. Move the app/config/assets and repair import aliases, CSS scanning, build scripts and runtime boundaries together; retain the upstream license/notices. Remove demo pages, unrelated HTS minting/transfer flows, contract debug tools, unused chain configurations, demo/sample data and dependencies only after auditing imports; do not delete useful SDK/network/connector code or existing tests blindly. Keep MetaMask as the sole user-facing wallet, with Ethereum Sepolia (chain ID 11155111) and Hedera Testnet (chain ID 296) connection and switching. Reuse the working wagmi/viem provider code, selecting an injected MetaMask connector; remove unused wallet integrations and avoid duplicate connector stacks. WalletConnect/Reown project IDs are not required by the injected-only path. Native HCS operations and autonomous Hedera swaps use separate restricted backend accounts, never the user’s MetaMask private key. Never allow mainnet execution. Use only npm/npx, one root package-lock.json, `npm ci` in CI and team clones; no Yarn/pnpm scripts or lockfiles. Fix incompatible lint/build scripts and do not bypass checks with ignore flags. Verify live MetaMask connect/disconnect, account and chain display, both network switches, signed login and appropriate HCS/Mirror smoke checks; missing credentials are BLOCKED, not success. Each import, normalization, cleanup or verification change must be a small coherent tested atomic commit; preserve Git history and frozen documents.


```text
aura/
  AGENTS.md
  IMPLEMENTATION.md
  README.md
  FEEDBACK.md
  .env.example
  src/
    app/                     # layout, /, /agents, /history, api routes
    components/              # wallet, TradeForm, AgentResults, DecisionPanel,
                             # AuditProof, ExecutionPanel, ui/
    modules/
      ai/                    # agents/, graph.ts, state.ts, policy.ts,
                             # prediction.ts, reputation.ts, tools/
      ens/                   # registry.ts, resolver.ts, records.ts,
                             # permissions.ts, signing.ts, service.ts
      web3/                  # uniswap/, hedera/, guard.ts, router.ts, service.ts
    workflows/               # investigation.ts, evaluate-prediction.ts, steps/
    shared/                  # types.ts, schemas.ts, interfaces.ts
    lib/                     # mongodb.ts, auth.ts, wagmi.ts, services.ts, config.ts
  scripts/ens/
  scripts/hedera/
  tests/                     # fixtures/, unit/, contracts/, integration/, e2e/
  docs/                      # feasibility.md, interfaces.md, architecture.md, demo.md
```

Create real wallet connection and authentication, shared types/Zod contracts, dependency injection, MongoDB repos, real service wiring with explicit unavailable states until configured and three minimal pages. Preserve existing code if repo is not empty. `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` must exist; use Vitest or equivalent for unit/contracts, optional Playwright for browser E2E. Set up CI for npm ci against the committed package-lock.json and the four verification scripts (lint/typecheck/test/build). CI must not require live wallet keys. Real smoke scripts must be opt-in, documented and never run automatically in CI.

## 5. Shared contract freeze (Day 1, all three)

The following is the normative baseline for `src/shared/`; owners implement and review complete Zod schemas and fixtures before independent adapter implementation. Use schema-inferred TS types and discriminate network, status, and `provenance: 'LIVE'` for verified runtime results (test fixtures may use a distinct test-only provenance). A graph result, UI state or boolean is not execution authorization. Fields below are required unless explicitly optional.

| Type | Required data and invariants |
|---|---|
| `TradeRequest` | Server-generated investigationId; authenticated userAddress; network (`ethereum-sepolia` or `hedera-testnet`); executionMode (`USER_SIGNED` or `AGENT_AUTONOMOUS` respectively); tokenIn/out; amountIn positive decimal integer string in raw units; slippageBps bounded integer; createdAt; schemaVersion. Validate token IDs/addresses and distinct pair. |
| `AgentIdentity` | normalized ensName; role from six-role enum; capabilities; version; signingAddress; resolverAddress; chainId; resolvedAtBlock (decimal string); blockHash. Authoritative roster from configured namespace and roles, not random ENS enumeration. |
| `EvidenceRef` | source ID, observation UTC timestamp, block/transaction reference where applicable, sanitized payload digest, evidence type, and explicit missing/stale reason where applicable. |
| `AgentReport` / `SignedReport` | investigationId, reportId, identity snapshot, role, risk integer 0..100 or missing, evidence[], summary, critical flags, schemaVersion; signed form binds canonical report hash, prediction hash if any, nonce, EIP-712 domain/version and signature. |
| `Prediction` / `SignedPrediction` | predictionId, investigationId, agent, network/pair, source and method/version, baseline and bounds as decimal strings, p integer basis points 0..10000, commit deadline/observation start/end, outcome tolerance and sampling rule, immutable signature and report binding. No arbitrary post-hoc outcome source. |
| `SwapQuote` | quoteId, provenance, network, provider/route, actor, token pair, raw amountIn/expectedOut/minOut, price impact and fees with units, createdAt/expiresAt, route or payload digest. Missing measurements are not zero. |
| `InvestigationReport` | requestId, provenance, reportVersion, roster, six report slots or explicit failure states, quote reference, evidence, commitment reference, findings and timestamps. |
| `PolicyDecision` | investigationId, reportHash, policyVersion, decision enum APPROVE/REVIEW/REJECT, score or missing, reasons, createdAt, provenance; bind approved constraints and quote if eligible. |
| `ApprovedTradeIntent` | intentId, investigationId, decisionHash, reportHash, audit proof reference, policyVersion, actor, network/chainId, token pair, amountIn, minOut, slippageBps, recipient, allowlisted route/router, quoteId/digest, expiry, executionMode and LIVE provenance. Server-stored, single-use; load from DB, not client JSON. |
| `UnsignedTransaction` | intentId, network/chainId, typed action (approval/permit/swap), target, calldata or typed data, value raw string, from, deadline; validate every generated action. |
| `CommitmentReceipt` / `AuditReceipt` | eventId, eventType, topicId, sequenceNumber decimal string, consensusTimestamp exact string, transactionId, message hash, state (submitted/verified/failed), provenance. |
| `ExecutionReceipt` | executionId, intentId, network, transaction reference, status, sender, recipient, actual amounts, fees, block/consensus reference, verification result; failure reason if needed. |
| `ObservedOutcome` / `EvaluationResult` | predictionId, source evidence, observed time and price, binary outcome or explicit invalid/unavailable status; evaluationId, Brier score if valid, identity snapshot, evaluatedAt, evidence digest and coverage counts. |
| `VerificationResult` | original signed payload (public only after reveal), salt, commitment/receipt, hash check, signature check or pending, timestamp check, final status and explicit reasons. |

Conventions: raw token quantities and block numbers are decimal strings; prices use decimal arithmetic, not binary floating point for money; UTC ISO-8601 for application times, exact seconds.nanoseconds strings for HCS. Use strict Zod validation at I/O, version all canonical payloads, make fixtures deterministic, disallow secrets in types crossing UI/workflow boundaries. Exact chain-specific token metadata and decimals must come from verified configuration or RPC. Chain IDs for EVM adapters are validated against the official deployment configuration and connected chain.

### Service interfaces (minimum methods)

```ts
interface AIService {
  investigate(request: TradeRequest): Promise<InvestigationReport>;
  evaluatePolicy(report: InvestigationReport): PolicyDecision;
  evaluatePrediction(prediction: Prediction, outcome: ObservedOutcome): EvaluationResult;
}
interface ENSService {
  discoverAgents(): Promise<AgentIdentity[]>;
  resolveAgent(name: string): Promise<AgentIdentity>;
  signReport(report: AgentReport): Promise<SignedReport>;
  verifySignature(report: SignedReport, identity: AgentIdentity): Promise<boolean>;
  // Historical lookup must use recorded block and confirm canonical block hash.
  resolveAgentAt(name: string, block: string): Promise<AgentIdentity>;
}
interface Web3Service {
  getQuote(request: TradeRequest): Promise<SwapQuote>;
  commitPrediction(prediction: SignedPrediction): Promise<CommitmentReceipt>;
  recordDecision(decision: PolicyDecision): Promise<AuditReceipt>;
  prepareUserSwap(intent: ApprovedTradeIntent): Promise<UnsignedTransaction[]>;
  executeAgentSwap(intent: ApprovedTradeIntent): Promise<ExecutionReceipt>;
  verifyTransaction(network: Network, txId: string, intentId: string): Promise<ExecutionReceipt>;
  revealPrediction(predictionId: string): Promise<VerificationResult>;
  recordEvaluation(result: EvaluationResult): Promise<AuditReceipt>;
}
```

`AIService.investigate` uses injected ENS and Web3 interfaces; workflows manage persistence, signing/commit boundaries and scheduling via explicit steps. P1 may split investigation into internal stages without changing the public API. Do not perform writes twice (graph and workflow must have one owner per side effect). `revealPrediction` checks hash and HCS evidence; P1 invokes ENS historical verification before accepting a score. `prepareUserSwap` returns a sequence because approvals/permits and swap can be separate; revalidate after any prerequisite and before presenting the swap. Test fixtures use matching schemas in test-only paths. Contract implementation refinements require updated fixtures, tests, affected owners' approval and a `docs/interfaces.md` entry; no edits to the frozen baseline.

## 6. Request lifecycle, APIs and persistence

Use independent state machines, rather than conflating a completed analysis with a completed trade or prediction.

- Investigation: CREATED → DISCOVERING → INVESTIGATING → COMMITTING → REVIEWING → SIMULATING → DECIDING → COMPLETED; ERROR is explicit; store final decision separately. Missing critical evidence ends in REVIEW or REJECT, never APPROVE.
- Execution: NOT_REQUESTED → ELIGIBLE → PREPARED → SUBMITTED → CONFIRMED; alternatively BLOCKED, EXPIRED, FAILED or UNKNOWN (reconcile before retry). REVIEW is not approval; no manual bypass in MVP. User cancellation leaves prediction evaluation intact.
- Prediction: PRIVATE_PENDING → COMMIT_SUBMITTED → COMMITTED → EVALUATION_DUE → REVEALED → EVALUATED; distinct EXPIRED_UNREVEALED, INVALID or OUTCOME_UNAVAILABLE states, with retry deadlines and reasons. Track all committed forecasts, even rejected or failed trades.

| API (proposed canonical routes) | Owner | Behavior |
|---|---|---|
| `POST /api/auth/nonce`, `/api/auth/verify`, `/api/auth/logout` | P1 | Random one-use expiring nonce, domain/URI/chain binding, signature, atomic consumption, secure session. |
| `POST /api/investigations` | P1 | Auth + schema + rate limit + idempotency key, create DB record, start workflow, return 202 and ID. |
| `GET /api/investigations/[id]`, `GET /api/investigations` | P1 | Owner-scoped read/paginated history; sanitized progress, results and status; never private predictions/salts. |
| `GET /api/agents` | P2 | Six configured ENS identities and resolution state; P1 joins reputation. |
| `POST /api/quotes` | P3 | Validated preview only, no execution right. |
| `GET /api/audit/[id]` | P3 | Verified audit references, commitment only before deadline; reveal/export after permitted reveal. |
| `POST /api/executions/prepare`, `/api/executions/confirm` | P3 | Authenticate owner, load server intent, guard; prepare user action, verify submitted transaction against intent. |
| `POST /api/executions/agent` | P3 + P1 | Authenticated explicit opt-in or internal durable execution, server intent only, atomic limits; never client-provided calldata. |

Use 400 for invalid input, 401/403 for auth/ownership failure, 409 for stale/conflicting intent, 429 for rate limits, 503 for unavailable dependency; do not disclose private data in errors. Use same-origin protections/CSRF mitigation for cookie-auth mutations. Poll with backoff, stop on terminal investigation and refresh independent execution/evaluation states.

| MongoDB collection | Owner | Keys / indexes |
|---|---|---|
| investigations, workflow_runs | P1 | investigationId unique; userAddress + createdAt; logical workflow key unique; run ID and status |
| reputations, evaluations | P1 | evaluationId and predictionId unique; agent name + identity version; aggregate via immutable deduped records |
| agents, identity_history | P2 | ensName + network + block unique for historical identity; TTL only on replaceable cache |
| predictions | P3 | predictionId unique; commitment hash; status + dueAt; private payload/salt restricted |
| audit_events | P3 | eventId unique; topicId + sequence unique when verified; status for reconciliation |
| quotes, executions | P3 | quoteId, intentId and executionId unique; tx reference unique per network when present; expiry and spend reservations |
| payments (optional priority) | P3 | paymentId and transaction reference unique; direction, denomination, amount, purpose |
| auth_nonces, sessions | P1 | nonce digest unique; expiry TTL plus explicit expiry check; session token digest |

Use atomic compare-and-set transitions, durable operation keys, and indexed reconciliation for all side effects. Store outbox/due records before submission; reconcile unknown transaction state with existing references. If a process dies between external write and DB update, recover by stable operation ID/message ID or transaction reference; never assume failure and resubmit a new swap. HCS duplicate messages may exist after ambiguous retries: dedupe logical event IDs and preserve all observed references. No claim of exactly-once delivery across networks. Store MongoDB credentials server-side, restrict roles, back up private forecasts, and ensure reveal/export is independently verifiable.

## 7. Person 1 — AI and workflows

| Task | Implementation | Completion evidence |
|---|---|---|
| AI-01 | Build LangGraph state, parallel Market/Security/Liquidity nodes with explicit reducers; validate structured outputs; bounded timeouts/retries and token budget. | Graph test exercises parallel fan-out, merge and missing evidence. |
| AI-02 | Market retrieves timestamped price/volatility/volume evidence and proposes one measurable prediction. Security inspects token contract/proxy/permissions via RPC; Liquidity consumes normalized quote. Unknowns remain unknown. | Three real reports with live source references; separately test known fixtures. |
| AI-03 | Red-team checks contradiction, stale/missing evidence, prompt injection; at most one evidence refresh. Simulation uses deterministic scenario math (price shock, slippage, fees) with assumptions. Decision agent proposes structured recommendation. | Six report slots, tested red-team challenge and stress scenarios. |
| AI-04 | Policy implementation below; evidence freshness, verified identities, valid signatures, live quote and commitment gates. | Boundary, critical-risk, non-live provenance, stale and missing-evidence tests. |
| AI-05 | Build durable workflow steps and independent due scheduler; coordinate ENS signing and HCS commitment/reveal. | Local and Vercel short sleep/restart smoke; rejected/cancelled trade still evaluated. |
| AI-06 | Verify historical identity, observe fixed outcome, compute score and aggregate; publish audit and UI status. | Known-score fixture; duplicate evaluation does not increment twice; live completed prediction evidence. |
| AI-07 | Integrate result UI, auth, history, service factory, CI and release. | Day 1 integrated vertical slice; final build and demo. |

**Policy v1 (illustrative MVP, not calibrated):** weighted risk = 0.20 market + 0.35 security + 0.20 liquidity + 0.15 red-team + 0.10 simulation. Confirmed critical violation or score >65 → REJECT; otherwise missing critical evidence, invalid identity/signature, stale quote or score >=30 → REVIEW; otherwise APPROVE. For a complete score use integer weighted units to avoid boundary float drift. Non-live or missing evidence must never produce a runtime APPROVE or eligible intent. LIVE execution also requires valid HCS proof of commitment and decision, fresh quote, explicit user authorization, allowed network/route and valid guard. No LLM output directly grants permission.

**Prediction v1:** market agent estimates probability that the final observed price lies within a specified inclusive range around a baseline. Fix source, pair, quote/base direction, units, observation window (default 30 minutes; explicitly configured 2–5 minute live demo only if source resolution supports it), sample selection and acceptable lag before signing. Choose a baseline from available evidence, then commit before observation start (and before evaluation/outcome). Never silently replace the source or sample rule. Red-team may flag a committed forecast but may not edit it; any new forecast gets a new ID, signature, and commitment. Evaluate all committed forecasts. Brier score = (p/10000 - outcome)^2; outcome 0 or 1; average valid evaluated forecasts only; show total committed, evaluated, invalid, unavailable and unrevealed separately, plus coverage. Do not score missing outcomes as losses or silently discard. P1 owns policy and forecast versioning.

**Durability:** use version-matched Workflow SDK docs, `start` from the appropriate supported context, deterministic workflow logic and side effects in steps. Pass opaque IDs, not secret payloads. Persist private payload first, then commit; immediately register independent due work with a stable prediction ID. A repair/reconciliation job scans committed due forecasts and unscheduled pending entries to recover crash gaps. Use durable sleep; no in-memory timers or long HTTP calls. Retry bounded transient provider errors, reconcile side effects and expose failure. Evaluation starts after deadline, regardless of execution decision. Reveal and score only after checking HCS timing, hash, signature and historical identity; anchor evaluation separately with retry state.

## 8. Person 2 — ENS identity (beginner-friendly sequence)

| Task | Implementation | Completion evidence |
|---|---|---|
| ENS-01 | Read current ENSv2 deployment/app developer docs, configure Sepolia RPC and funded test wallet; register available parent or use team-controlled existing one. | Parent ownership and transaction link; no fixed name assumed available. |
| ENS-02 | Create six subnames: `market`, `security`, `liquidity`, `redteam`, `simulation`, `decision` under configured parent; assign separate signing EOAs and resolver configurations. | Six real resolutions at recorded block; testnet explorer links. |
| ENS-03 | Populate address, `aura.role`, `aura.capabilities`, `aura.version`; validate metadata and trusted role mapping. | Readback matches configured roster. |
| ENS-04 | Delegate only allowed text key (capabilities) to its agent; use isolated resolver per agent or demonstrably equivalent isolation. | Allowed update succeeds; cross-agent update, role change and address change fail (simulate/revert proof). |
| ENS-05 | Implement `ENSService`, historical lookup and EIP-712 report signatures, key/address checks, domain/version/nonce and digest binding. | Correct signature passes; modified report/prediction, wrong domain/signer and mismatched historical block fail. |
| ENS-06 | Integrate `/agents` and discovery route; show real identity or unavailable clearly. | UI lists six names, roles, signer and block; P1 consumes the live service; contract fixtures stay in tests. |

ENSv2 scoped setter permissions are based on record arguments, not automatically on a name. Do not use one shared resolver with unrestricted capabilities grants across six names. Use distinct resolver instances or prove per-agent isolation with negative tests. Agent keys must not control registry ownership or broad resolver roles. Parent owner keys are separate, setup-only and not deployed to application. Use server-side test signer keys, not user wallet keys. Normalize names using appropriate ENS library; verify signatures against the recorded canonical block snapshot, not only the latest address. If historical lookup is unsupported by the RPC, do not mark historical verification successful. P2 can complete all service and UI tests against fixtures before real registration; F-02 is the live gate.

## 9. Person 3 — Web3 and accountability

| Task | Implementation | Completion evidence |
|---|---|---|
| WEB-01 | Create restricted HCS topic submit configuration; build mirror client, logical event IDs and receipt verification; use separate audit payer and trading signer. | Topic submission and matching mirror sequence/timestamp; replay-safe event test. |
| WEB-02 | SHA-256 commitment/reveal using canonical JSON, cryptographic random 32-byte salt, private DB storage, exact timestamp checks and public export. | Known vector, tamper, wrong salt and late-commit tests; live proof. |
| WEB-03 | Uniswap same-chain classic quote, allowance/permit/swap sequence, normalize units and freshness, decode/validate router actions, user signs. | Real Sepolia quote and confirmed transaction; wrong recipient/router/token/amount/chain and expired intent blocked. |
| WEB-04 | SaucerSwap Hedera Testnet quote and restricted swap using dedicated funded project account; verify token associations, slippage, fees, router ABI, balances. | Real successful testnet swap; no user asset custody; cap and duplicate tests. |
| WEB-05 | Guard, intent issuance support, atomic execution reservation, receipt verification and reconciliation for both lanes. | Reverted/unrelated tx rejected; uncertain submission reconciled without a second swap. |
| WEB-06 | Quote/execution/audit API and UI integration, explorer references, audit export. | P1 consumes real service; UI visibly reports actual statuses. |
| WEB-07 (optional priority) | Optional actual customer/provider payments and net revenue ledger. | External payment evidence, costs and fees; no fabricated revenue. |

### Transaction safety

Use allowlisted network, token, target/router, function selectors and route constraints. Validate actor, recipient, amount, minOut, deadline, native value and all approval/permit spenders, amounts, signatures, nested commands; reject arbitrary calls, unlimited approvals, cross-chain or unsupported routes. If a route cannot be fully decoded, reject it. Check fresh quote against approved intent: material changes require a new analysis/approval; never silently relax minOut. Simulate where available. For user mode, enforce same connected authenticated wallet; display approval/permit and swap separately and ask user to sign through wallet; no server custody. Guard cannot prevent a wallet from trading outside AURA.

Autonomous mode is separately enabled by server flag and explicit authenticated request; signer holds only project's testnet balance. Proposed demo caps: 5 HBAR equivalent per swap, 20 HBAR equivalent UTC daily total, 100 bps slippage. For MVP use HBAR-denominated input only (or explicitly validated conservative conversion); include applicable fee reservation in daily spend. Configure fixed recipient, token/router allowlists, low balance and kill switch; atomically reserve budget and intent before signing and reconcile confirmed/failed/unknown status. No LLM access to signer; no user-supplied calldata. Use unique execution ID and persist signed transaction reference before submission where possible; retries use existing reference, not fresh signed swaps. Receipt verification checks chain, successful execution, sender, intended target/calldata and token events/actual output; status success alone is insufficient. Anchor confirmed executions and record errors separately. Testnet-only caps are proposed defaults, not production safeguards.

### Commitment protocol v1 (P1/P2/P3 agree test vectors)

1. P1 generates immutable prediction and report; P2 signs report hash and prediction hash with EIP-712. Normalize canonical JSON using a pinned RFC 8785-compatible implementation; use versioned domain separation, explicit encoding and no undefined/BigInt in hashed JSON. Use the same published canonical test vector across modules. Bind full prediction body, signer identity snapshot, report digest and signature in the signed envelope; avoid circular hash dependency by signing unsigned report/prediction digests, then hashing the signed envelope for commitment.
2. P3 creates random salt (32 bytes, lowercase hex), computes lowercase SHA-256 hex over UTF-8 canonical JSON of `{domain:"AURA_PREDICTION_V1", signedPrediction, salt}`, stores exact private payload/salt and operation ID before HCS submission. HCS publishes only minimal versioned event metadata, predictionId, investigationId, signer identity reference, commitment hash, eventId; no private data or PII beyond agreed public agent identity.
3. Verify topic ID, event type, logical event ID, exact message content, sequence and consensus timestamp using mirror data. The verified consensus timestamp must be before fixed observation start/deadline. Receipt-only or pending mirror proof does not authorize a swap. Allow indexing delay with bounded backoff; late/missing commit is invalid, never backdate.
4. After outcome deadline, reveal original payload and salt; recompute exact hash; P1 checks P2's historical ENS signature and timing. Provide downloadable JSON evidence and HCS references. HCS reveal event references public bundle hash/location or contains payload when within limits; don't claim a hash alone exposes the underlying data. Store public reveal durably and support independent recomputation.
5. P1 evaluates and P3 anchors evaluation. Every committed prediction is in the denominator for coverage. Unrevealed after retry deadline becomes EXPIRED_UNREVEALED, not deleted. Preserve rejected/failed/cancelled trade forecasts.

HCS events: `REPORT_COMMITTED` (signed market report or report bundle digest), `PREDICTION_COMMITTED`, `DECISION_FINALIZED`, `TRADE_EXECUTED`, `TRADE_FAILED` (where appropriate), `PREDICTION_REVEALED`, `OUTCOME_EVALUATED`, `EXPIRED_UNREVEALED`. Include schema version, eventId, investigation/prediction ID, digest and related event refs. Use HCS as audit evidence, not workflow database; keep payload under verified topic message limits or design explicit chunk verification.

## 10. Frontend, configuration and security

Three pages only: `/` (P1 + P3) wallet, trade input, progress of six agents, evidence, decision, independent prediction/transaction statuses, user execution actions and proof; `/agents` (P2 + P1) ENS names, roles/capabilities, signer, identity status, sample count, Brier score and coverage; `/history` (P1 + P3) authenticated investigation history, audit refs and reveal export. Neutral functional UI, responsive, loading/empty/error states. No mock mode or seeded demo data; execution disabled until real eligibility is verified. Never show “verified” for unresolved evidence, or prediction contents before reveal. Public agent identity can be shown; private investigation history cannot.

`.env.example` placeholders (no actual secrets):

```dotenv
MONGODB_URI=
MONGODB_DATABASE=aura
OPENAI_API_KEY=
OPENAI_MODEL=
SEPOLIA_RPC_URL=
AUTH_SECRET=
APP_ORIGIN=
ENS_PARENT_NAME=
ENS_AGENT_KEYS_JSON=
UNISWAP_API_KEY=
HEDERA_ACCOUNT_ID=
HEDERA_PRIVATE_KEY=
HEDERA_TOPIC_ID=
HEDERA_MIRROR_URL=
HEDERA_AGENT_ACCOUNT_ID=
HEDERA_AGENT_PRIVATE_KEY=
SAUCERSWAP_API_KEY=
PRICE_SOURCE_ID=
PREDICTION_WINDOW_SECONDS=1800
ENABLE_TESTNET_EXECUTION=false
ENABLE_AUTONOMOUS_EXECUTION=false
```

Add exact public deployment addresses, pair/route allowlists, budgets and provider settings in validated server config once verified. ENS setup owner key is separate local script environment, not Vercel. All secrets server-only; use `server-only` imports; `NEXT_PUBLIC_` only for genuinely public data. Strict parsing of booleans and configuration; missing required live config fails closed. Never fall back to mock execution or mock runtime responses. No secret or unrevealed payload in browser, Git, logs, workflow args/results or traces. Wallet authentication uses secure cookie, one-use expiring nonce and verified message origin; validate authorization on every mutation and private read. Rate-limit model calls and execution. Treat external evidence as data, not instructions; reject injection in tools/LLM outputs. Document key rotation/revocation and stop switches.

## 11. Two-day execution schedule and immutable task assignments

Two development days from kickoff, with four delivery checkpoints. Times below are relative working hours (assume approximately 10 productive hours per day; adjust check-in times without relaxing acceptance). All tasks start TODO; live feasibility must be proven. Maintain actual status exclusively in `FEEDBACK.md`. P1/P2/P3 in the owner column mean WY/FY/Wendy, not priority. Every P0 is release-blocking.

| ID | Target | Owner | Priority | Task | Depends on |
|---|---|---|---|---|---|
| BASE-01 | D1 H0–2 | WY | P0 | Scaffold, real auth/DB, pages, CI | — |
| SKILL-01 | D1 H0–1 | All (Wendy leads) | P0 | Install and verify Hedera skills | — |
| F-01 | D1 H0–2 | WY | P0 | Stack/Workflow/wallet/OpenAI smoke | — |
| F-02 | D1 H0–2 | FY | P0 | ENS testnet smoke | — |
| F-03 | D1 H0–2 | Wendy | P0 | Uniswap smoke | — |
| F-04 | D1 H0–2 | Wendy | P0 | HCS/SaucerSwap smoke | SKILL-01 |
| F-05 | D1 H1–3 | WY/Wendy | P0 | Real price source feasibility | F-03/F-04 |
| BASE-02 | D1 H0–2 | All (WY leads) | P0 | Freeze schemas/interfaces/test fixtures | BASE-01 (draft immediately) |
| ENS-01 | D1 H1–3 | FY | P0 | Parent and setup | F-02 |
| ENS-02 | D1 H2–5 | FY | P0 | Six subnames and addresses | ENS-01 |
| ENS-03 | D1 H3–6 | FY | P0 | Records/readback | ENS-02 |
| ENS-04 | D1 H5–8 | FY | P0 | Delegated permission negatives | ENS-03 |
| ENS-05 | D1 H5–10 | FY | P0 | Service/signing/historical proof | ENS-03, BASE-02 |
| ENS-06 | D2 H0–3 | FY | P0 | Agents page/discovery | ENS-05 |
| AI-01 | D1 H2–4 | WY | P0 | Parallel graph | BASE-02 |
| AI-02 | D1 H3–6 | WY | P0 | Three agents and forecast | AI-01, F-05 |
| AI-03 | D1 H5–8 | WY | P0 | Red team, simulation, decision | AI-02 |
| AI-04 | D1 H6–9 | WY | P0 | Deterministic policy | AI-03 |
| AI-05 | D1 H7–D2 H2 | WY | P0 | Durable investigation/evaluation | AI-04, WEB-02 |
| AI-06 | D2 H0–4 | WY | P0 | Evaluation/reputation | AI-05, ENS-05, F-05 |
| WEB-01 | D1 H2–4 | Wendy | P0 | HCS/mirror adapter | F-04, BASE-02 |
| WEB-02 | D1 H3–6 | Wendy | P0 | Commit/reveal and vectors | WEB-01 |
| WEB-03 | D1 H5–10 | Wendy | P0 | Uniswap adapter/user flow | F-03, BASE-02 |
| WEB-04 | D1 H7–D2 H3 | Wendy | P0 | SaucerSwap guarded execution | F-04, BASE-02 |
| WEB-05 | D1 H5–D2 H4 | Wendy | P0 | Guard, receipt, reconciliation | BASE-02; guard precedes both live swaps |
| WEB-06 | D2 H2–5 | Wendy | P0 | API/UI/audit export | WEB-01–05 |
| INT-01 | D1 H8–10 | All (WY leads) | P0 | First real integrated investigation, sign/commit, schedule outcome | AI-01–04, ENS-05, WEB-02, AI-05 investigation stage |
| INT-02 | D2 H4–6 | All | P0 | Both live swap lanes, completed due evaluation, reject path | AI-05/06, ENS-05, WEB-03–06 |
| AI-07 | D2 H5–7 | WY | P0 | Integration, deploy, CI | INT-02 |
| REL-01 | D2 H7–10 | All | P0 | Regression, live proof, demo, final sign-off | AI-07, ENS-06, INT-02 |
| WEB-07 | After P0 | Wendy | P1 | Real payments if time or required by competition | REL-01 unless payments are mandatory; then verify before release |

### Four checkpoints (do not defer integration to the final hours)

| Checkpoint | Exit gate |
|---|---|
| Day 1 H2 — foundation | Freeze contracts, protect baseline, branches/credentials/skills verified, real provider smoke evidence or named BLOCKED issues. |
| Day 1 H10 — vertical slice | Real six-agent output, ENS resolution/signing, HCS commitment and independent evaluation scheduled. Uniswap and Hedera execution adapters underway; guard before signing. Start the real forecast early enough to mature before Day 2 final testing. |
| Day 2 H6 — feature freeze | Both actual testnet swaps and verified receipts, real reveal/outcome/score, reject/no-swap and cancelled/failed evaluation paths; real UI integration. No new features after this checkpoint. |
| Day 2 H10 — release | All P0 tests/evidence reviewed, CI green, Vercel deployment actually tested, demo reproducible, no fake runtime data, clean Git history and unanimous sign-off. |

Critical path: live feasibility + contracts → real AI, ENS and HCS in parallel → integrated signed commitment and independent evaluation → guarded swaps/receipts → release. The windows overlap for incremental work and integration, not permission to skip prerequisites. This is an aggressive two-day target, not a guarantee. Keep one verified pair per network, one prediction type, minimal UI and no optional extras. Wendy owns both DEXs and HCS; WY may help with generic UI/tests and integration without taking over Wendy's module; FY stays ENS-only. Escalate blockers within 30 minutes; keep integrating completed small changes. If any P0 remains unverified at deadline, report NO-GO, never fake evidence or remove requirements.

## 12. Verification and release gate

Attach proof to PR or `docs/demo.md`; no passing claim without actual evidence. Use deterministic fixtures for unit tests and opt-in live testnet smoke; the latter are not replaced by mocks.

| Check | Owner | Acceptance |
|---|---|---|
| T-01 | P1 | CI installs using npm ci against package-lock.json; lint, strict typecheck, unit/contracts and production build pass. |
| T-02 | P1 | Wallet login nonce replay, wrong domain/chain and cross-user access rejected; unavailable provider state visible and no execution possible. |
| T-03 | P1 | Six agents produce typed evidence; parallel merge, bounded retries, missing data; policy thresholds 29/30/65/66 and critical override tested. |
| T-04 | P2 | Six real ENS subnames; readback and permission negative tests; signature tampering, wrong signer/domain, historical rotation checked. |
| T-05 | P3 | Live HCS commit + mirror timestamp, canonical vector, mutated payload/salt, wrong topic, duplicate logical event and late commit checked. |
| T-06 | P3 | Live Uniswap Sepolia confirmed swap verified against intent; wrong actor/target/amount/recipient, stale quote and unrelated tx rejected. |
| T-07 | P3 | Live SaucerSwap testnet swap from project signer; cap, budget race, disabled flag, unsupported route and duplicate/unknown retry tested. |
| T-08 | P1/P3 | Live rejected/reviewed trade never executes; committed forecast still evaluated; user-cancelled/failed trade does not block due workflow. |
| T-09 | P1/P2/P3 | Reveal hash/signature/timing verified; observed outcome matches pinned source; score known fixtures p=.75, o=1 → .0625 and o=0 → .5625; duplicate evaluation deduped. |
| T-10 | P1/P3 | Crash/retry between DB and HCS/transaction/scheduler reconciles; pending evidence visible; unrevealed/unavailable coverage tracked. |
| T-11 | All | Three responsive pages, no private keys/salts in client/logs, no mock or hardcoded runtime data, authenticated history and public reveal export after deadline. |
| T-12 | All | Deployed testnet-only Vercel URL, live links/IDs and demo reproduction instructions; no P0 blockers outstanding. |

**Demo runbook:** fund test accounts and verify allowlists before recording; connect wallet; select confirmed pair; start investigation; show six identities/evidence and HCS commitment; show deterministic approved intent; sign Uniswap action and confirm receipt; request a separate capped autonomous SaucerSwap action and verify receipt; run a rejected case and show no transaction; show a previously matured live prediction's reveal, proof and Brier score, plus current coverage. If using shorter live window, label it and choose before commitment; never fast-forward consensus time. Keep recorded real evidence as backup; don't imply a replay is a new live transaction. Keep test data and real demo IDs clearly separated.

**Release sign-off:** Person 1 verifies P0 checklist and CI, Person 2 signs off ENS evidence, Person 3 signs off execution/HCS evidence. All approve remaining risks. If any required live result or safety check fails, use NO-GO for full MVP; document limitations and disable affected execution paths. An incomplete preview may expose honest unavailable states, but never simulated success and never count as a completed live MVP.

## 13. Daily coordination and change control

At kickoff each person selects tasks by ID. Check in at the four milestones and immediately on blockers. Update status and evidence only in `FEEDBACK.md`, never in these two frozen files. Commit after each small coherent verified change, even within a single task or prompt. The unit of commit is one behavior/change, not one file, one prompt, one whole task or a batch of unrelated changes. Include its necessary implementation, test and directly relevant supporting edits together. Run focused tests, inspect `git diff` and `git diff --cached`, selectively stage only the intended change, commit immediately, then move to the next change. Do not use `git add .` blindly. Push your own branch frequently and submit reviewed PRs; preserve atomic history (avoid squash-merging unrelated changes). Use messages such as `feat(ens): resolve agent signing address`, `test(hcs): reject modified commitment`, `fix(ai): preserve rejected forecast evaluation`. No empty or cosmetic commits to inflate counts. Status values TODO / IN_PROGRESS / BLOCKED / IN_REVIEW / DONE. DONE means tests and evidence reviewed, not just code generated. Use one active P0 task per owner where practical; group reviewed PRs by related behavior while preserving small atomic commits. Maintain separate branches/worktrees for parallel Codex sessions. P1 merges integration, no direct main pushes; review public schema changes jointly. Do not resolve conflicts by discarding another owner's work.

`FEEDBACK.md` entry template:

```md
### YYYY-MM-DD — Person N — TASK-ID
- Status: TODO | IN_PROGRESS | BLOCKED | IN_REVIEW | DONE
- Delivered / files:
- Tests run and results:
- Evidence / PR / sanitized transaction or proof reference:
- Blocker / dependency / owner / next action:
- Contract change (none or approved decision):
- Next task:
```

If requirements conflict, stop the affected mutation, record the proposed change in `FEEDBACK.md` and continue unrelated tasks. No contributor or coding agent may edit these frozen planning files, delete failed checks, or move P0 to optional. See [AGENTS.md](AGENTS.md) for coding-agent rules.

## 14. Reference documentation and open decisions

Public docs checked on 2026-12-05; they describe supported mechanisms, not successful AURA transactions. Use version-matched installed documentation and verify real deployment/configuration at kickoff.

- ENSv2 [app developers](https://docs.ens.domains/ensv2/tutorial-app-developers/), [deployments](https://docs.ens.domains/learn/deployments/), [subnames](https://docs.ens.domains/ensv2/subnames/), [permissioned resolver](https://docs.ens.domains/ensv2/permissioned-resolver/).
- Uniswap [supported chains](https://developers.uniswap.org/docs/trading/swapping-api/supported-chains), [integration guide](https://developers.uniswap.org/docs/trading/swapping-api/start-building/integration-guide).
- Hedera [HCS](https://hedera.com/service/consensus-service/), [start building](https://hedera.com/start-building/); SaucerSwap [developer documentation](https://docs.saucerswap.finance/) and [Hedera Agent Kit plugin](https://github.com/hedera-dev/hak-saucerswap-plugin) (optional adapter, verify installed version and testnet support).
- [Official Hedera skills](https://github.com/hedera-dev/hedera-skills) (required coding-agent installation; verify skill discovery and source).
- [LangGraph.js workflow concepts](https://docs.langchain.com/oss/javascript/langgraph/thinking-in-langgraph); [Vercel Workflow SDK](https://github.com/vercel/workflow); [Codex repository guidance](https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex).

Open decisions at kickoff: actual parent name and registration method; funded addresses, real liquid pairs/router/ABI, source and sample cadence; SDK versions; exact available development time, model budget and deployment limits; whether competition payments are mandatory. Two days is an aggressive requested timebox, risk weights/thresholds/caps are demonstration defaults, and live integration has not been run. Treat this file as the implementation baseline, not a claim of completed code or audited safety.
