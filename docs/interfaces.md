# AURA Shared Interfaces (`BASE-02`)

**Review status:** draft implementation; not a jointly approved contract freeze. Existing service signatures are unchanged by the foundation hardening.

**Schema version:** `1.0.0` (`SCHEMA_VERSION` in [schemas.ts](../src/shared/schemas.ts))

## Module Boundaries

- [types.ts](../src/shared/types.ts) & [schemas.ts](../src/shared/schemas.ts): Zod schemas and inferred TypeScript types shared across AI (`src/modules/ai/`), ENS (`src/modules/ens/`), Web3 (`src/modules/web3/`), workflows (`src/workflows/`), and API routes.
- [interfaces.ts](../src/shared/interfaces.ts): Service contracts `AIService`, `ENSService`, and `Web3Service`.
- [services.ts](../src/lib/services.ts): Server-only factory wiring injected adapters. Default unconfigured adapters fail closed with `ServiceUnavailableError` (HTTP `503`), never synthetic runtime data.
- Person 2 (`ENSService`) and Person 3 (`Web3Service`) must never import each other directly.

## Canonical Commitment Protocol v1

Implemented in [canonical.ts](../src/shared/canonical.ts):

1. Canonicalization uses RFC 8785 (`canonicalize@5.1.0`) and rejects `undefined`, `BigInt`, and non-finite numbers.
2. Prediction commitments hash UTF-8 canonical JSON of `{ domain: "AURA_PREDICTION_V1", signedPrediction, salt }` with lowercase SHA-256 (`64` hex chars), where `salt` is `32` lowercase hex-encoded random bytes (`64` hex chars).
3. Shared test fixtures and deterministic commitment test vectors live strictly in [contracts.ts](../tests/fixtures/contracts.ts) and are never imported by `src/`.

## Key Invariants

- Raw token amounts and block numbers are decimal strings.
- Hedera consensus timestamps require exact `seconds.nanoseconds` strings (`^\d+\.\d{9}$`).
- `ApprovedTradeIntent` strictly requires `provenance: "LIVE"`.
- Non-verified `EvidenceRef` entries must provide an explicit `unavailableReason`.

## Required review before BASE-02 freeze

The current Zod types establish shapes and some invariants; they are not signature verification, policy authorization or live proof. WY, FY and Wendy must agree on and test the remaining invariants before dependent integration is accepted:

- Bind intent and unsigned-transaction network, chain ID and execution mode consistently. `TradeRequest` already checks network/mode; the intent and unsigned transaction shapes do not yet enforce the corresponding relation.
- Bind report roles to identity roles and the authoritative roster; normalize ENS names and enforce the configured Sepolia identity chain/domain. A syntactically valid address or signature is not a verified identity.
- Validate prediction price ordering, units, source rules and commit/observation timing; bind signed hashes to the exact canonical unsigned payload. Confirm role/source/roster rules and test vectors together.
- Require internally consistent verified receipt/reveal/outcome states. Test-fixture provenance is accepted by several data shapes; runtime policy and transaction guards must reject it. `LIVE` is a claim requiring provider verification, not a self-authenticating label.

No shared schema refinement or schema-version change was made in this session because the baseline requires affected owners' approval. Record that approval and the version decision here and in `FEEDBACK.md`, then update schemas, fixtures and negative tests together. Until then, do not issue execution intents or describe BASE-02 as frozen.

## Person 1 history read contract

`GET /api/investigations` is a private status-summary API, separate from the three module service interfaces. It requires the server session, accepts only bounded `limit` and opaque `cursor`, and always queries by the session wallet. `src/lib/history-schema.ts` defines its client-safe response: `items` containing investigation ID, network, creation time and three independent lifecycle states, plus `nextCursor` or null.

Persistence writers must store a lowercase top-level `userAddress` and the summary fields using the existing state enums. The read projection excludes all other fields and validates the result again before response. `401` means missing/expired session, `400` means invalid query/cursor, and `503` means an unavailable or invalid storage result. Only a successful database read with no records returns an empty list. Responses are private and uncached. This adds no signing, execution or reveal authorization and changes no module service signature.

### AI-private analysis boundary — 2026-12-06

The specialist refactor adds schemas under `src/modules/ai/evidence.ts` and `agents/report.ts`, not new shared module contracts. `AnalysisRequest` is a token-level analysis request for chain 296 or 11155111; it is not a `TradeRequest` or transaction intent. A trusted server adapter may supply validated observations via `runInvestigation` dependencies. HTTP clients cannot submit observations. Stress inputs include a source-bound quote, raw amount and token pair, common USD valuation, itemized costs, expiry and declared sensitivity budgets. They do not authorize execution or replace Web3's approved quote/intent schemas.

Internal reports now distinguish AVAILABLE/UNAVAILABLE, name their method, and omit risk when unavailable. Internal `PolicyDecision` distinguishes a LOW_RISK/REVIEW/REJECT analytical recommendation from the final REVIEW/REJECT disposition; it never emits APPROVE without live proof integration. It adds always-false execution eligibility and explicit integration blockers. The shared `AIService`, `ENSService`, `Web3Service` and Zod schemas remain unchanged and unimplemented/unconfigured where previously blocked. Do not cast these internal results to shared signed reports or LIVE provenance. A future mapper requires affected-owner approval and must validate identity snapshots, report IDs, version/hash bindings and historical signing proof.

The optional pretrained boundary is server-only, pins approved artifact/manifest hashes, and produces an unsigned range-probability candidate. It is not a shared `SignedPrediction`. ENS signing must bind the final reviewed shared report and prediction digests; HCS commitment and timing must verify before any execution or evaluation authorization. The user requested ENS integration later, so no ENS/Web3 internals, service signatures or permissions were changed.

### Fixed-proposal economic gate — 2026-12-06

User-authorized analysis inputs are 1,000 HBAR (100000000000 tinybar), destination USDC 0.0.429274 (six decimals), and a proposed 5 HBAR service tariff (500000000 tinybar). No payment or swap is authorized by these settings. Dynamic/performance pricing is deferred.

`src/modules/ai/economics/gate.ts` is AI-private; it leaves shared module interfaces unchanged. Trusted future quote adapters must supply a predeclared baseline and the genuinely selected alternative for the same actor, network, pair, amount and liquidity snapshot, within comparable times, with live fee-estimate references and expiry. Outputs are net of token/protocol fees. Incremental value in tinybar is `(optimizedOutputRaw - baselineOutputRaw) * valuationNumerator / valuationDenominator - (optimizedNetworkFee - baselineNetworkFee)`. The rational valuation must have an actual source/evidence reference; no USDC=$1 peg or synthetic AI uplift is assumed. User surplus is incremental value minus 5 HBAR; service margin is 5 HBAR minus complete per-run agent operating costs. Both must be strictly positive; equality fails. Network fees used before execution are explicitly estimates, not measured receipts or guarantees.

Operating-cost records cover inference, APIs, blockchain, infrastructure and other attributable service costs, with run binding, references and conversion evidence. Missing billed/metered data cannot become zero. A zero value requires a documented billed/metered/no-usage record, not a default. Schema/reference checks do not prove ledger honesty; only reviewed trusted server sources may supply evidence. Risk assessment evidence must bind the same comparison run. Red-team and all 100 scenario evaluations must pass with no missing coverage. Economic PASS never issues an execution intent and always retains executionEligible=false here.

`GET /api/proposed-trade-analysis` performs only public fixed-proposal token/pool reads and existing analysis. The repository still lacks real configured baseline/optimized quote and operating-cost sources, so this path returns top-level decision FAIL and explains the missing evidence. It does not label reserve math as a quote or claim an optimizer has generated value. V1 direct-pool inventory is not an exhaustive route search or a verified execution allowlist. Web3 quote/receipt adapters remain owner work; paid operating-cost evidence and billing integrations are not simulated.

### Liquidity ENS handoff integration — 2026-12-06

The reviewed ENS handoff merged into wy is consumed through unchanged ENSService contracts. The service factory constructs createEnsService for a configured parent/Sepolia RPC; optional server signer keys enable signing. Authenticated POST /api/investigate injects this service into the graph. Public preview endpoints do not sign. No ENS/Web3 internals or shared schemas were changed.

After validating Liquidity findings and before the parallel-node join, the graph maps an AVAILABLE provider-backed report to AgentReportSchema. A server-generated investigation/report ID, exact finalized identity snapshot, original observation digest/reference and canonical summary bind the complete internal findings, method, timestamp, token and chain. A provider-candle reference remains a provider reference, never an EVM block. Evidence VERIFIED means the trusted adapter validated the referenced payload; it does not certify the market's safety or an executable quote. Only the real resolver/signing/verifier path can establish LIVE attribution. TEST_FIXTURE identity snapshots are rejected at this mapping boundary.

The exact returned report must match the proposed payload, carry no forecast hash, and pass the merged ENS verifier (including historical block/signer checks). The graph accepts it as liquidityIdentity.status=VERIFIED only then. Lookup, signer mismatch, substitution, verification or timeout failures withhold the Liquidity report and pool outputs before Red-team, Simulation and Decision; other stages continue with missing evidence. Policy 2.2.0 remains executionEligible=false. Only Liquidity attribution is integrated; other five signatures, forecast-aware signing/verification, commitment timing/deduplication and execution authorization remain outstanding. No persistent report history or HCS proof is implied by the returned signed envelope.

Live acceptance command, using server environment secrets and no transaction submission:

```bash
AURA_LIVE_ENS_SMOKE=1 node --conditions=react-server --import tsx tests/manual/liquidity-ens-smoke.ts
```

This obtains real wrapped-HBAR (0.0.15058) Testnet observations, signs/verifies one Liquidity report, and verifies that changing its signed summary fails. It prints only public proof references. It does not execute or price the proposed 1,000 HBAR-to-USDC swap, charge the 5 HBAR tariff or prove economic eligibility. Missing settings/evidence must fail or report NOT RUN. Frontend acceptance additionally needs configured wallet login/database/origin.
