# AURA completion checklist

Reviewed 2026-12-06 on `wy`, Person 1 integration scope. This is a mutable working checklist; AGENTS.md and IMPLEMENTATION.md remain frozen. IN_REVIEW means implementation evidence exists, not human acceptance. Local codes below subdivide baseline tasks without changing scope.

## 0. Restore a trustworthy verification baseline

- [ ] R01 / BASE-01 IN_REVIEW (22e9173): replace obsolete demo catalog assertion with checks for the current compact stress UI. Evidence: focused UI suite passes.
- [ ] R02 / AI-06 IN_REVIEW: repair outcome observation against existing shared schemas; use exact decimal comparisons, fixed source/network/pair/sampling and observation-time validation. Evidence: boundary, stale/wrong-source and unavailable tests.
- [ ] R03 / AI-06 IN_REVIEW (engine; live verifier integration pending): repair evaluation against existing SignedPrediction/VerificationResult contracts; withhold scores until commitment, original-payload signature and historical identity are verified. Evidence: tamper, missing historical proof and non-live failures.
- [ ] R04 / AI-06 IN_REVIEW (pure scoring/aggregation; storage/UI pending): exact Brier result serialization; deduplicated identity-scoped aggregation; coverage denominator includes every committed forecast; empty samples have no invented score. Evidence: vectors, replay, pending and empty-sample tests.
- [ ] R05 / AI-05 IN_PROGRESS (dispatch/schema repaired; durable trigger/live recovery pending): repair Workflow dispatch and validated schedule storage; recover admission uncertainty without duplicate runs. Evidence: concurrent scheduling, changed terms, restart and dispatch-retry tests.
- [ ] R06 / BASE-01 IN_REVIEW (clean install/lint/typecheck/648 tests/build PASS; baseline separately blocked): lint, strict typecheck, unit/contracts, production build and reproducible npm install. Preserve unrelated staged changes.
- [ ] R07 / team BLOCKED: resolve frozen IMPLEMENTATION.md ownership differences against kickoff outside implementation workflow. Do not edit baselines or bypass check.

## 1. Presentation and wallet (P1; UI-01/02/03, F-01)

- [ ] P01 IN_REVIEW (connector/UI/dependency cleanup; browser acceptance pending): MetaMask-only injected connection, both Sepolia and Hedera Testnet; remove unused connectors/project-ID configuration. Verify installed version APIs before edits.
- [ ] P02 IN_REVIEW (both-chain auth/tests; live browser acceptance pending): verify connect/disconnect, account/chain changes, network switches and genuine signed login in browser; clear private views on identity changes.
- [ ] P03: render real quote expiry, policy, HCS proof and independent investigation/execution/prediction states.
- [ ] P04: expose guarded user transaction preparation/signing and autonomous execution controls; show pending/unknown/reverted states honestly.
- [ ] P05: show verified receipts, reveal/evaluation evidence, reputation sample size and coverage; preserve owner-only private history and forecast secrecy before deadline.
- [ ] P06: browser acceptance for both supported pairs, errors, rejected decisions, account changes and refresh/recovery. No invented results.

## 2. Application and durability (P1; AI-05, BASE-01, INT-01/02)

- [ ] A01: prove read-only investigation Workflow admission/worker execution and local/preview restart recovery with MongoDB; inline analysis is not durable forecast acceptance.
- [ ] A02: private immutable original forecast/report/salt storage through existing Web3 interfaces before HCS submission.
- [ ] A03: after verified commitment, independently register evaluation due work, including rejected/cancelled/failed trades; repair commitment-to-schedule crash gap.
- [ ] A04: durable sleep until fixed deadline; schema-validated opaque Workflow arguments; no secret forecast content in workflow logs/arguments.
- [ ] A05: invoke bounded due-schedule reconciliation using the existing deployment, with authorization and race protection; no extra service.
- [ ] A06: immutable evaluation persistence and publish/reconcile states; restart-safe identity/nonce/event deduplication and indexes.
- [ ] A07: protected quote/audit/intent/prepare/execute/receipt routes: session ownership, origin/CSRF, Zod, rate limits and idempotency; never accept client approval/calldata as authority.

## 3. Identity and signing (ENS owner + P1; ENS-01..06)

- [ ] E01 IN_REVIEW: review recorded six-name roster, role/capability/version/signers and isolated own-capability/protected-edit permission evidence; rerun deployed reads.
- [ ] E02 IN_REVIEW: review existing live Liquidity report signature/tamper evidence and historical lookup.
- [ ] E03: integrate dedicated signers for remaining reports; no owner/setup key reused as agent key.
- [ ] E04: owner-reviewed forecast signing contract binding original report digest, prediction digest, nonce and fixed EIP-712 domain. Update docs/interfaces.md and fixtures only with affected-owner approval if public contracts change.
- [ ] E05: historical block/hash and original-payload verification at commitment/reveal; timing and nonce replay enforcement. Unavailable proof cannot authorize scoring/execution.
- [ ] E06: deployed discovery/signature integration acceptance. ENS owner changes stay in their branch; ownership-name conflict remains R07.

## 4. AI and evidence (P1; AI-01..04/07, F-01/F-05)

- [ ] I01 IN_REVIEW: review real parallel specialist graph, reducers and bounded failure handling; preserve real quotes and source lineage.
- [ ] I02: integrate bounded read-only OpenAI structured output with provider-boundary Zod validation; external text cannot supply policy overrides or signing targets. Explicit authorization before paid smoke.
- [ ] I03: complete instrument-specific security and network-bound market history; uniform sampling and trustworthy source timestamps. Missing evidence stays unavailable.
- [ ] I04: derive immutable forecast with declared source, method, probability, bounds, tolerance, sampling and future deadlines; sign/commit before Red-team/Simulation/Decision.
- [ ] I05: signed report/forecast -> HCS graph integration, without casting private analysis shapes into shared LIVE contracts.
- [ ] I06: measured economics for the supported pairs: matched standard/optimized route comparison, common valuation/snapshot, chain fees and operating costs; avoid LP-fee double counting. Unknown costs never become zero.
- [ ] I07 BLOCKED external: activate a pretrained artifact only if a real operator-approved artifact and evaluation data are supplied; distinguish this from the existing quantitative baseline. No synthetic model claims.

## 5. Policy, audit and transaction authority (P1 + Web3/ENS owners; WEB-02/05/06, INT-01)

- [ ] D01: verify live prediction commitment and exact expected HCS event/topic/sequence/time before execution eligibility.
- [ ] D02: persist deterministic final decision and verify decision anchor against immutable report/policy/approval constraints; REVIEW/REJECT events are not approval.
- [ ] D03: server-issued immutable ApprovedTradeIntent repository, owner-bound ID lookup and single-use lifecycle; block changed terms and cross-user IDs.
- [ ] D04 BLOCKED contract review: resolve authenticated session context for prepareUserSwap without casts/client-supplied identity; coordinate interface/schema version decisions.
- [ ] D05: bind actual approval, actor, network, target, decoded action, tokens, amount, minOut, recipient, quote digest/expiry, caps and slippage on every action.
- [ ] D06: guarded refresh/reanalysis when quote expires during HCS processing; never silently relax approved terms.
- [ ] D07: negative integration evidence: forged intent, wrong owner/chain/router/calldata, unknown nested command, stale proof/quote, missing signature, duplicate submission, cap and kill switch.

## 6. Execution (Web3 owner + P1; WEB-03/04/05/06)

- [ ] X01 IN_REVIEW: preserve existing DEX quotes/builders/guards/receipt verifiers, prepared calldata, reservations and atomic budgets; review operator smoke evidence separately.
- [ ] X02: connect Uniswap server preparation to authenticated same-wallet MetaMask Sepolia signing and persisted submission/receipt reconciliation.
- [ ] X03: connect SaucerSwap through the full autonomous guard using project-only signer, verified live audit, explicit opt-in, fee-inclusive budgets and kill switch.
- [ ] X04: persist before submission; reconcile unknown outcomes against original transaction rather than creating another swap; bind actual receipt to stored intent.
- [ ] X05 BLOCKED explicit live authorization: one capped app-approved MetaMask Uniswap swap and one fully guarded autonomous SaucerSwap swap, with genuine receipt/amount/fee evidence. Prior operator smoke is not full acceptance.
- [ ] X06: approved/rejected/reverted/unknown/retry integration acceptance with no duplicate money-moving retries.

## 7. Accountability and reputation (P1 + ENS/Web3 owners; AI-06, WEB-02, F-05)

- [ ] Q01 BLOCKED source decision: agree and live-verify historical price source, pair/network mapping, exact sampling rule, granularity and tolerance for each forecast. No latest-price substitution.
- [ ] Q02: reveal only after deadline; retain original payload/salt and verify exact original commitment, receipt/timestamp, forecast signature and historical ENS block hash.
- [ ] Q03 Web3 owner: repair reveal-anchor retry after REVEALED transition, including failure before outbox reservation; restart/retry evidence.
- [ ] Q04: score only verified predictions/outcomes with deterministic Brier math; record INVALID/OUTCOME_UNAVAILABLE/EXPIRED_UNREVEALED without fabricated scores.
- [ ] Q05: deduplicated reputation by identity/version; committed-forecast denominator, sample size and coverage; no zero-score success for empty samples.
- [ ] Q06: persist evaluation before publishing, anchor through existing HCS outbox, verify exact event and recover pending/failed publication without recomputing immutable scores.
- [ ] Q07: expose public revealed evidence and final report while protecting unrevealed payloads/private history.
- [ ] Q08: demonstrate independent delayed evaluation for approved/rejected/cancelled/failed execution and crash recovery end to end.

## 8. Release gate (P1 coordinates; all owners accept)

- [ ] L01: review/update mutable status and interface docs so stale TODO/completion claims do not override code/evidence.
- [ ] L02: clean-install CI: frozen-file check, lint/typecheck/test/build without secrets or live transactions; negative and recovery tests pass.
- [ ] L03: secret scan/client-bundle boundary review; test fixtures isolated from runtime; flags off by default; no mainnet/user key custody.
- [ ] L04: prepare one Vercel project, HTTPS origin and managed secrets; preview acceptance. Deployment requires explicit authorization.
- [ ] L05: reproduce sanitized live evidence for wallet, ENS permissions/signatures, HCS commitment/decision/reveal/evaluation, both guarded swaps and reputation.
- [ ] L06: human review of every mandatory acceptance gate, documented demo and owner sign-offs. Full MVP remains NO-GO while any mandatory lane is unavailable/unverified.
- [ ] L07: optional payments/additional pairs/calibration/polish only after P0 or a formal team scope decision.

Execution order: R01 -> R02 -> R03 -> R04 -> R05/R06, then P01/A01 and identity/source contract dependencies, I02/I03/I04 -> A02/A03/I05 -> D01..D07 -> X02..X06, Q02..Q08 and final release gates. Independent P1 tasks may proceed when owner/external gates are blocked. Each coherent behavior is tested, reviewed and committed immediately. No item is DONE without human-reviewed acceptance.
