# FY Web3/Hedera handover

Updated 2026-12-06, Asia/Kuala_Lumpur. This is a continuation guide, not a completion or release sign-off. See `FEEDBACK.md` for chronological evidence and `docs/hedera-stages.md` for the agreed stages.

## Handover to WY: integration pieces built in her area (2026-12-06 evening)

FY built these on `fy` (commits `2403f5d`..`cf4783d`) and hands them over to WY to own and restyle. No separate review gate was requested. Status stays IN_REVIEW until the acceptance evidence is checked.

| Piece | Files | What it does | WY next |
|---|---|---|---|
| Request status tracker | `src/lib/request-stages.ts`, `src/components/RequestStageTracker.tsx`, `docs/request-stage-contract.md` | One row per backend `FLOW_STAGES` entry, using backend status words unchanged | Restyle freely; keep `deriveRequestStages()` as the only mapping. `progress.evaluation` is now written on scheduling and when a due evaluation is blocked. |
| Review panel | `src/components/ReviewPanel.tsx` | Result digest + explicit HCS-audit and execution consent → `POST /api/investigations/[id]/review`; shows continuation status, HCS link and reasons | Restyle; consider retiring the legacy `/approve` button on the `/?id=` page. |
| MetaMask signing | `src/components/SignPreparedSwap.tsx` | Signs exactly the stored PREPARED Sepolia swap, blocks a second swap, then verifies | Restyle only. Signing and verification logic is FY's Web3 lane. |
| Verify route | `src/app/api/investigations/[id]/execution/route.ts`, `src/lib/user-swap-verification.ts` | Owner-only; stores only verified CONFIRMED or REVERTED-of-the-prepared-tx | FY's Web3 lane. |
| Forecast commitment | `src/lib/forecast-commitment.ts`; default `afterSpecialists` in `src/lib/trade-analysis.ts`; outcome-aware progress in `investigation-graph.ts` | Sign once → persist privately → `commitPrediction` → verify → `scheduleEvaluation`; retries reuse the saved forecast | Supply an approved model (`learnedPrediction`); confirm pair/source naming (`<tokenAddress>/USD`, `CLOSE_AT_OR_BEFORE_END`, tolerance 0) together with the outcome observer. |
| Agent reputation (AI-06) | `src/lib/agent-reputation.ts`; `src/app/api/agents/route.ts`; `src/app/agents/page.tsx` | `GET /api/agents` adds each resolved identity's public track record: committed, evaluated, pending, invalid, unavailable, unrevealed, mean Brier, coverage. Forecast contents never leave the server; storage failure gives UNAVAILABLE | Restyle the column. Numbers stay at zero evaluated until the evaluator is unblocked (item 3 below). |

**Still open in WY's area. Until these are resolved, no swap is prepared:**

1. Approval requires six verified report signatures (`approval-graph.ts:43–60`). The code already signs all six: market, security and liquidity in `sign_reports`, and red-team, simulation and decision inline in the node wrapper (`deferSigning` is false for them; re-investigation re-signs). An earlier note here said only three were signed; that was wrong. What is missing is configuration: `ENS_AGENT_KEYS_JSON` needs all six private keys, each matching its ENS signing address (Wendy).
2. `economicDecision` is hard-coded to `"FAIL"` (`trade-analysis.ts:119`).
3. The evaluator is never called (`src/workflows/evaluate-prediction.ts` records BLOCKED). It needs an agreed historical price source, pair, unit and candle rule.
4. The frozen baseline check fails because of `6fb7c83`. This is a team decision.

## User intent and authority

- FY explicitly confirmed **Web3/Hedera ownership on branch `fy`**, despite contradictory FY/Wendy assignments in the frozen documents. This clarification is recorded in FEEDBACK; do not infer other people's assignments.
- Continue all Web3 stages, **one small tested change and immediate commit at a time**. State the plan and meaningful checkpoints without asking approval for routine implementation.
- User explicitly approved replacing the dirty wagmi 3 upgrade with wagmi 2.19.5, adding Hiero SDK 2.91.0 and regenerating the root lockfile while preserving the other manifest choices. This has been applied and committed; do not ask again.
- User requested this handover when usage reaches 20%. The agent cannot inspect the account's remaining usage percentage, so this document was created proactively at a completed checkpoint.
- No live paid action, topic creation, account completion, permission change, approval or swap has been specifically approved or performed. AGENTS section 3 says: “Ask for explicit authorization before a live testnet swap, permission mutation or paid action; verify testnet, signer and caps first.” Prepare and test a concrete operation before asking. Generic “continue all stages” is not a reviewed spending cap.
- Never print, repeat, commit or copy private environment values into this document. User supplied a key in chat and then configured it privately; exposure was explained. Do not reproduce it. Keep execution flags off.

## What exists now

| Commit | Delivered | Evidence / limit |
| --- | --- | --- |
| `2f96647` | Earlier Next 16 Webpack startup repair | Previously verified startup/build, but current uncommitted edits reverted the important configuration. Do not assume the repair remains active. |
| `f195678` | `scripts/hedera/preflight.mjs`, 29 tests, staged plan | Public Testnet RPC/mirror/account connectivity verified. No signing. |
| `fcf2f57` | `scripts/hedera/verify-signer.mjs`, 15 tests | Local ECDSA public-key derivation/current-key comparison. Live result is a matching **hollow account alias**, not a completed native account. |
| `7b65ce3` | Approved compatible SDK/wallet dependency graph | SDK 2.91.0, wagmi 2.19.5, RainbowKit 2.2.11; clean npm ci and original 90 tests passed on Node 22. |
| `72e3f65` | `src/modules/web3/hedera/mirror.ts`, 29 tests | Exact HCS transaction/message verification; exercised live by the setup message (VERIFIED). |
| `628210c`–`d6232ba` | `hedera/events.ts`, `publisher.ts`, `audit-store.ts`, `submitter.ts` | Application HCS outbox: canonical public events, reserve-before-sign, bounded mirror re-reads, provably-dead-only retries, MongoDB store, capped SDK submitter. Unit tested; no live app event yet (first real one is INT-01). |
| `d381749`, `bba58ab` | `src/modules/web3/commitment.ts`, `prediction-store.ts` | WEB-02 commit/reveal with private salt, timing, tamper and resume rules. Needs MongoDB + real signed forecast for live proof. |
| `6585755`, `9805eba` | `src/modules/web3/service.ts` | `createHederaWeb3Service(...)` implements Web3Service HCS lanes and Hedera quotes; swaps/Uniswap fail closed. Not wired into `src/lib/services.ts` (P1). |
| `a2d2355` | `src/modules/web3/saucerswap/` | Verified Testnet allowlist; live read-only quote PASS (`AURA_LIVE=1 npx vitest run tests/live`). |
| `bac11a6` | `src/modules/web3/guard.ts` | Autonomous-lane intent guard (caps, allowlists, quote and audit binding). |

The existing application foundation contains wallet/auth/config/database/history/service contracts. AI, ENS and full Web3 service implementations are not complete. The new mirror module is not connected to routes, UI or the service factory. **Hedera is partially initialized for diagnostics and SDK development; the application's end-to-end Hedera integration is not operational yet.**

Mirror module behavior:

- Fixed public Testnet endpoint; bounded requests, redirects forbidden, no automatic retry.
- Native `account@seconds.nanoseconds` transaction ID converted to Mirror REST ID; nonce zero and non-scheduled transaction required.
- Checks a successful matching HCS operation, topic, payer, exact base64 of expected UTF-8 bytes and exact consensus timestamp. An optional sequence from the SDK receipt must match.
- Rejects malformed/unsafe integer data, altered bytes, unrelated transaction records, multiple successful records and multi-chunk payloads. One original success plus duplicate-transaction records is supported.
- Distinguishes NOT_INDEXED, UNAVAILABLE, INVALID_PROOF and TRANSACTION_NOT_SUCCESSFUL. Provider details are sanitized.
- Does not yet verify topic permissions, logical event deduplication in storage, forecast timing, ENS signatures or execution authorization. LIVE means a verified mirror read, not permission to trade.

## Live account evidence and missing configuration

Public Testnet account: `0.0.11749638`; EVM alias: `0x67F8D4755D146031206683c26EE1CCAe93e22579`.

Earlier read-only checks observed chain ID 296, a non-deleted account, and 510 testnet HBAR (`51000000000` tinybars). Re-query before any spending; this is historical evidence, not a balance guarantee. Mirror returned `key: null`. Local ECDSA derivation matches the alias, producing `HOLLOW_ALIAS_MATCH`/BLOCKED. This is not a wrong-key diagnosis. A separately authorized native transaction paid by and signed with this account may complete it; no completion has occurred.

`.env.local` exists and is ignored. HEDERA_ACCOUNT_ID/HEDERA_PRIVATE_KEY are configured. Do presence-only inspection before relying on this inventory, since the user may edit it. At last inspection these dependencies were absent:

- HEDERA_TOPIC_ID and separate HEDERA_AGENT_ACCOUNT_ID/HEDERA_AGENT_PRIVATE_KEY.
- MongoDB/auth settings needed for durable application storage and authenticated mutations.
- Sepolia RPC and Uniswap API credentials.
- SaucerSwap API credential; public contract read-only quoting may avoid this dependency for the feasibility check.

Live HCS setup is VERIFIED (2026-12-06): restricted topic `0.0.11750180`, create tx `0.0.11749638@1796496756.321986529`, setup message tx `0.0.11749638@1796497585.776220649`, sequence `1`, consensus `1796497591.959407432`. The create transaction also completed the hollow account; `verify-signer.mjs` now returns CURRENT_KEY_MATCH. Attempt records are in ignored `.env.hcs-setup/`; never delete them. There is still no live forecast commitment, real quote or swap proof. Never invent one.

## Workspace and verification

Repository: `/Users/limfangyee/dev/agenticmarkets`; branch: `fy`. Check status again before every write.

These existing dirty files were preserved and are not part of the new mirror commit:

- `AGENTS.md`: pre-existing Next-generated blocks/drift. Immutable; never manually restore or edit it during implementation.
- `next-env.d.ts`, `tsconfig.json`: existing generated/type changes.
- `next.config.ts`: uncommitted removal of the previous agent-generation controls/root setting; still has Webpack configuration.
- `package.json`: only the pre-existing dev/build script reversion remains dirty (`next dev` / `next build` without `--webpack`). Approved dependency changes are committed separately.

`IMPLEMENTATION.md` was untouched. Frozen baseline check against `22b8716` remains blocked by existing AGENTS drift. Running Next dev/build can modify AGENTS again, so both were deliberately NOT RUN this checkpoint. Coordinate with P1/team to resolve baseline replacement outside implementation, and restore a reviewed compatible startup configuration without allowing Next to rewrite frozen files. Do not bypass the baseline check.

Toolchain required: Node 22.23.4/npm 10.9.9. Default shell has Node 24/npm 11. A temporary npm-exec installation supplied the supported binaries at:

```sh
export PATH=/Users/limfangyee/.npm/_npx/3546100980e2b3bd/node_modules/node/bin:$PATH
node --version
node /Users/limfangyee/.npm/_npx/3546100980e2b3bd/node_modules/npm/bin/npm-cli.js --version
```

That cache path is session-local convenience, not a portable project setting. Use a normal supported Node installation if unavailable. Calling the npm CLI file directly avoided a broken temporary npm shell shim. `npm exec --offline` could not find registry metadata, even though the binaries existed.

Verified: earlier normal `npm ci` installed 966 packages; latest full suite **163/163 tests passed across 19 files**; lint, strict project typecheck and separate script checkJs passed under Node 22.23.4. SDK import/Testnet client construction and the actual read-only setup plan passed without signing or submission. npm emits a transitive valtio/use-sync-external-store React peer warning and dependency deprecation warnings; do not suppress them with force/legacy flags or claim browser acceptance.

Useful commands (with supported toolchain):

```sh
node --env-file=.env.local scripts/hedera/preflight.mjs
node --env-file=.env.local scripts/hedera/verify-signer.mjs
npm test -- tests/unit/hedera-preflight.test.ts tests/unit/hedera-signer.test.ts tests/unit/hcs-mirror.test.ts
npm run lint
npm run typecheck
npm test
```

The signer diagnostic intentionally exits 1 for a hollow account. Do not weaken it to get a green result. The mirror module now uses erasable TypeScript syntax so the Node 22 setup CLI can import it directly. Node emits a harmless MODULE_TYPELESS_PACKAGE_JSON warning; do not change the shared package module type merely to hide it.

No new commits were pushed this session. The branch already had many local commits ahead of origin; inspect the full outgoing history and ownership before pushing, preserving atomic history. No force push or deployment.

## Exact next stage: finish WEB-01 / F-04 HCS

Latest development checkpoints: commit `bba7554` adds `scripts/hedera/setup-plan.mjs`, frozen unsigned SDK transactions and a versioned public setup plan. It fixes create/message fees at 2/1 HBAR, one chunk, 120-second validity, one submission attempt and no transaction-ID regeneration. Admin/submit key and 90-day renewal payer are explicit; no custom fees or fee-schedule key. Thirteen tests inspect actual SDK serialization, including decoding the message in native Node (jsdom's typed-array realm is incompatible with that SDK decoder). The 3-HBAR immediate fee ceiling is proposed, not authorized, and does not represent a lifetime renewal cap.

Commit `15ec4e2` adds `scripts/hedera/setup-journal.mjs`: exclusive immutable attempt records, file/directory fsync before submission, strict plan/payer/hash binding and no resubmission after crashes or ambiguous failures. Eight tests cover concurrent attempts, restart, incomplete writes, changed plans and symlinks. A crash after reservation but before signing intentionally requires reconciliation/manual review; never delete the record to force a retry. This is a single-host smoke journal, not MongoDB application persistence.

The runner `scripts/hedera/hcs-setup.mjs` is now implemented. Default/`--plan` verifies account binding and saves only a public plan; `--apply <hash>` requires that exact plan and durably reserves each action before signing; `--reconcile` reads existing references without reading keys or submitting. Creation must be successful and the actual topic's keys, creation timestamp, memo, renewal payer/period and absence of fees must match before the message can be sent. A current native account key is required for the message; a matching hollow alias is accepted only for creation. No automatic payment retries. Repeated `--apply` reconciles existing attempts and may submit the other planned action only if it has never been reserved.

Read-only `--plan` succeeded on 2026-12-06 with account `0.0.11749638`, matching hollow alias and sufficient observed balance for the caps. Public plan hash: `1b0e94b0d24f42863c5b34dbe932b62773ac9e4f0a3316582f0fb00d3dd49ea8`; event ID: `4a637c1d-dea9-4132-8e1a-9efb9cc48cd6`. The public plan is saved in `.env.hcs-setup/plan.json` (ignored, directory 0700/file 0600). No key or signed bytes are in it. No creation/message attempt has been reserved. **Update:** FY authorized the operation; both actions were applied once and reconcile returned VERIFIED. See the FEEDBACK entry "WEB-01 / F-04 live HCS setup". Do not run `--apply` again.

```sh
# Public review / read-only reconciliation:
node --env-file=.env.local scripts/hedera/hcs-setup.mjs --plan
node scripts/hedera/hcs-setup.mjs --reconcile
# Only AFTER explicit authorization for the reviewed effects and caps:
node --env-file=.env.local scripts/hedera/hcs-setup.mjs --apply 1b0e94b0d24f42863c5b34dbe932b62773ac9e4f0a3316582f0fb00d3dd49ea8
```

Immediate next step is authorization, then actual live proof. The implementation checklist below has now been addressed through the command preparation; retain it as acceptance/review guidance. If the first apply returns NOT_INDEXED, wait and reconcile existing references; do not delete state, regenerate IDs or increase fee caps. Never mark the lane complete from an accepted SDK response alone.

1. Read IMPLEMENTATION, FEEDBACK and the installed HCS skill. Skills were discovered/read; a fresh installer was not run. Existing skills-lock pins official source revision `8b1fccd8ccbbe73e928037b76028caf79900b12e`. Do not run an installer over frozen files.
2. Implement an opt-in restricted-topic setup/smoke tool, with a plan-only default. Use the installed SDK APIs, not guessed signatures. Topic admin and submit keys must be explicit. Decide and document auto-renew behavior: SDK 2.91.0 defaults the auto-renew account to the payer during freeze. Do not silently promise a one-time total lifetime cost.
3. Build actual unsigned transactions and test decoded bodies: only Testnet; configured payer; explicit admin/submit keys; no custom topic fees; one short public setup event, at most 1024 UTF-8 bytes and one chunk; fixed per-operation max fees; execution flags remain off. No private predictions in this message.
4. Persist stable event/operation IDs and transaction IDs before submission. Use exclusive/atomic state transitions. A local ignored journal can support the standalone smoke tool, but is not a substitute for the later MongoDB application outbox. Persist possible submission before network execution; an uncertain result must reconcile the existing transaction rather than create a fresh paid operation. Do not automatically replay money-moving calls.
5. Test crash gaps, repeat invocation, unknown response, fee caps and wrong account/network. SDK methods verified to exist include `setMaxAttempts`, `setRegenerateTransactionId(false)`, `setMaxTransactionFee`, `setMaxChunks(1)`, `setRequestTimeout`, and transaction serialization. Verify how each behaves in the actual builder. Receipt queries are free; do not accidentally switch to paid record/topic queries.
6. Commit this coherent change. Then present FY the exact payer, operations, permission effects, fee caps and hollow-account completion effect, and ask for explicit paid-action authorization. **No concrete amount has been approved yet.**
7. After authorization, submit within caps, reconcile receipts, verify restricted topic configuration and exact message with the new mirror verifier. Recheck account current key after completion. Record only sanitized real topic/transaction/sequence/timestamp/fee references. Missing mirror indexing is pending, not success. Commit evidence; retain IN_REVIEW until human acceptance.

## Current next steps (after 2026-12-06 build session)

WEB-01 live setup is VERIFIED and the HCS application layer, WEB-02 service, SaucerSwap quote and agent guard are committed (see FEEDBACK entry "WEB-01 app layer, WEB-02, WEB-04 quote, WEB-05 guard", including four BASE-02 contract notes). Remaining Web3 work, in order:

1. Atomic daily budget reservation (fee-inclusive, UTC day, 20 HBAR) and execution record for the agent lane. Needs a storage decision: `src/lib/mongodb.ts` (shared) has no budget collection; coordinate with WY before adding one.
2. SaucerSwap swap builder (`swapExactETHForTokens`-style call through RouterV3 with HBAR value, token association check for SAUCE on the trading account), receipt verification against intent (sender, router, actual SAUCE received), reconciliation of unknown submissions. **Blocked** on a separate funded trading account and a specific live-swap authorization from FY.
3. Uniswap Sepolia quote and user-signed action builder plus user-lane guard. **Blocked** on `UNISWAP_API_KEY` and `SEPOLIA_RPC_URL`.
4. Quote/audit/execution API routes and UI (WEB-06) once WY wires the service factory and MongoDB is configured.

## Remaining stages after that checkpoint

| Stage | Required implementation / acceptance | Dependency |
| --- | --- | --- |
| WEB-02 | Private signed prediction/salt persisted before HCS; canonical domain-separated hash; fixed vectors; exact timing, tamper, wrong-salt, duplicate/recovery and reveal/export checks | MongoDB, BASE-02 agreement, ENS signing/historical verification. Existing `src/shared/canonical.ts` has hash helpers; reuse without silently changing shared contracts. |
| F-03 / WEB-03 quote | Real Uniswap Sepolia same-chain classic quote and transaction construction; verify actual router ABI, tokens, units, freshness, allowance/permit sequence | Uniswap API key, Sepolia RPC, funded user wallet, liquid supported pair |
| F-04 / WEB-04 quote | Verify SaucerSwap Testnet contracts/tokens/associations/liquidity and read-only quote | Live public contract verification; separate trade signer before execution |
| WEB-05 / user execution | Server-stored single-use intent, live audit and full decoded-action checks; explicit user-signed swap; actual intended receipt | Auth, DB, policy/ENS/HCS evidence, fresh quote, wallet authorization |
| WEB-05 / autonomous execution | Separate project-only signer, opt-in, atomic daily/per-trade fee-inclusive budgets, kill switch; uncertain-state reconciliation | Dedicated funded signer; no reuse of audit key; separately approved capped swap |
| WEB-06 / INT-01/02 | Real service factory/routes/UI, authenticated mutations, honest pending/error states; predictions evaluated even when trading rejects/fails | P1 workflow/AI and P2 ENS integration, shared-contract approvals |

BASE-02 is still blocked for joint review; read `docs/interfaces.md`. Do not alter public types under the guise of Web3 implementation. Full MVP remains NO-GO until all mandatory live lanes are verified. Optional payments (WEB-07) remain deferred.

## Research already done (documentation is not live protocol proof)

- [Hollow account completion](https://docs.hedera.com/evm/development/accounts#how-completion-works).
- [HCS topic creation and keys/auto-renew](https://docs.hedera.com/native/consensus/create-topic).
- [Mirror transaction lookup](https://docs.hedera.com/api-reference/transactions/get-transaction-by-id), [message by timestamp](https://docs.hedera.com/api-reference/topics/get-topic-message-by-consensustimestamp).
- [Uniswap supported chains](https://developers.uniswap.org/docs/trading/swapping-api/supported-chains) documents Ethereum Sepolia. [Supported-chains API](https://developers.uniswap.org/docs/api-reference/get_supported_chains) requires an API key. No authenticated call or real quote performed.
- [SaucerSwap deployments](https://docs.saucerswap.finance/developers/contracts.md) currently documents Testnet V1 RouterV3 `0.0.19264`, factory `0.0.9959`, WHBAR contract `0.0.15057`, WHBAR token `0.0.15058`, SAUCE token `0.0.1183558`; V2 router `0.0.1414040`, quoter `0.0.1390002`. These are documentation references, **not yet verified deployment allowlists**. Query Testnet mirror/code before using. Never substitute mainnet IDs.
- [SaucerSwap V1 quote](https://docs.saucerswap.finance/developers/v1/swap/swap-quote.md) documents `getAmountsOut(uint256,address[])` through free JSON-RPC/mirror calls. This may allow independent quote feasibility while API credentials are missing. No quote has been executed yet.

## Copyable continuation prompt

> Read AGENTS.md, IMPLEMENTATION.md, FEEDBACK.md and docs/web3-handover.md without modifying the frozen files. FY confirmed Web3/Hedera on fy. The capped restricted-topic/message CLI, journal, topic permission checks and exact mirror verifier are implemented. Check whether FY has explicitly authorized the saved 3-HBAR immediate-fee plan; if not, request that specific authorization before apply. Then execute/reconcile without replacing attempt records and record real evidence. Dependencies are repaired; do not ask to approve them again. Preserve all listed dirty startup files and private environment values. Keep one small verified behavior per commit and report each checkpoint. Continue remaining stages only within their dependencies and authorization. Keep this handover current.

## Session log: 2026-12-06 build session (appended)

Appended after the live HCS setup and the follow-up build session. **Earlier sections are kept as written; where they disagree with this section, this section wins.** Superseded statements:

- "No live paid action ... has been specifically approved or performed": FY authorized the dev account `0.0.11749638` for the HCS setup, and it was applied once. It was not an open spending authorization: a live swap still needs its own explicit approval (AGENTS section 3).
- "There is still no live ... real quote": a read-only live SaucerSwap quote has now passed (below). There is still no live forecast commitment and no swap proof.
- "Latest full suite 163/163": the current suite is 268 passed and 1 skipped (opt-in live test), across 28 files.
- The copyable continuation prompt above is stale: setup is already applied. Use the updated prompt at the end of this section.

### What was done, in order

1. **Live HCS setup applied and verified.** On FY's instruction, `hcs-setup.mjs --apply` was run with the saved plan hash. The topic was created, the message was sent on a later re-apply that reused the creation record, and read-only `--reconcile` returned VERIFIED. Evidence is in the "Live account evidence" section and the FEEDBACK entry "WEB-01 / F-04 live HCS setup". Total fees were about 0.667 HBAR. The balance afterwards was `50933297579` tinybars. **Do not run `--apply` again.**
2. **Application HCS layer (WEB-01).**
   - `628210c` `hedera/events.ts`: strict canonical public event v1.
   - `c5c970b` `hedera/publisher.ts`: reserve-first outbox. The transaction ID is stored before signing; mirror re-reads are bounded and free; a new paid attempt is made only when every earlier attempt provably cannot execute; at most 3 attempts.
   - `db803d9` `hedera/audit-store.ts`: MongoDB `audit_events` store with conditional updates.
   - `d6232ba` `hedera/submitter.ts`: frozen single-chunk SDK message, 0.05 HBAR fee cap, one node, no SDK retries.
3. **WEB-02 commit/reveal.**
   - `d381749` `commitment.ts`: the private forecast and salt are saved before only the hash is published. A late commit is marked INVALID, never backdated. Reveal is allowed only after `observationEnd`, and the exact HCS message is re-checked.
   - `bba58ab` `prediction-store.ts`: MongoDB `predictions` store with immutable payload, salt and hash.
4. **Web3Service adapter.** `6585755` and `9805eba` in `service.ts`:
   - Live: commit, reveal, decision anchoring, evaluation anchoring and Hedera quotes.
   - Uniswap quote and both swap lanes throw `ServiceUnavailableError`.
5. **WEB-04 quote.** `a2d2355` `saucerswap/`: verified Testnet V1 allowlist, HBAR input only. The router output is cross-checked against the pair reserves and fails closed beyond 50 bps.
6. **WEB-05 guard (autonomous lane).** `bac11a6` `guard.ts`: checks flags, kill switch, trading actor and recipient, router and token allowlists, 5 HBAR and 100 bps caps, expiry, a matching stored LIVE quote, and the verified DECISION_FINALIZED digest. **The 20 HBAR daily cap is declared but not enforced yet**: that is the budget reservation task below.
7. `97b142a` and `7a8ccc9`: FEEDBACK and handover evidence updates.

### Verification state

- Run under Node 22.23.4: full vitest suite 268 passed, 1 skipped; strict `tsc` clean; eslint clean on `src`, `tests` and `scripts`.
- `next build` and `next dev` were **NOT RUN**, because they rewrite the frozen `AGENTS.md` while `next.config.ts` is dirty.
- Live read-only quote:
  - Command: `AURA_LIVE=1 node_modules/.bin/vitest run tests/live`.
  - Pair `0.0.2656382`.
  - Result: 1 HBAR gives 55689035 raw SAUCE (6 decimals), minOut 55132144.
- No application-layer HCS event has been published. A smoke or dummy decision event would be fake audit evidence; the first real event belongs to INT-01.
- Tooling notes:
  - SDK `Transaction.fromBytes` fails under jsdom, so the submitter tests decode in a child Node process. Do not switch the test environment to node: shared `tests/setup.ts` needs `window`.
  - The pre-commit hook runs eslint and typecheck through lint-staged.

### Wiring for WY (P1 owns `src/lib/services.ts`)

> Superseded on 2026-12-06 by `createConfiguredWeb3Service(config)`; see "Web3Service function reference (for WY)" at the end of this file. `createHederaWeb3Service` no longer exists.

```ts
createHederaWeb3Service({
  payerAccountId: HEDERA_ACCOUNT_ID,          // audit payer, server-only
  privateKey: HEDERA_PRIVATE_KEY,             // never logged or sent to the client
  topicId: HEDERA_TOPIC_ID,                   // 0.0.11750180
  tradingAccountId: HEDERA_AGENT_ACCOUNT_ID,  // optional; must differ from the payer, or construction throws
  auditEvents: await getCollection(COLLECTIONS.auditEvents),
  predictions: await getCollection(COLLECTIONS.predictions),
});
```

Both collections already have the unique indexes the stores rely on: `uniq_event_id` and `uniq_prediction_id`. `ensureDatabaseIndexes` must have run first. The commit and reveal calls throw `CommitmentError("PENDING")` or `AuditPendingError` while the mirror has not indexed yet. Callers (workflow steps) should retry later through durable reconciliation, not resubmit.

### Still blocked, and on whom

| Item | Blocked on |
| --- | --- |
| `HEDERA_TOPIC_ID=0.0.11750180` in `.env.local` | FY (only `HEDERA_ACCOUNT_ID` and `HEDERA_PRIVATE_KEY` are present at last key-name check) |
| Daily budget reservation (fee-inclusive, UTC day, 20 HBAR) | Storage decision with WY. The shared `executions` collection exists but has no budget design yet. |
| SaucerSwap swap builder, SAUCE association, receipt check, reconciliation | A separate funded ECDSA trading account (`HEDERA_AGENT_ACCOUNT_ID` / `HEDERA_AGENT_PRIVATE_KEY`), then FY's explicit approval of one capped live swap |
| Live WEB-02 commitment | `MONGODB_URI` and a real ENS-signed forecast |
| Uniswap Sepolia lane (WEB-03 / user-signed WEB-05) | `UNISWAP_API_KEY`, `SEPOLIA_RPC_URL` |
| Routes and UI (WEB-06) | WY factory wiring, MongoDB |
| BASE-02 contract notes 1 to 4 (FEEDBACK) | Joint review: WY plus the affected owners |
| Push of `fy` (62 local commits ahead of `origin/fy`) | FY decision. Review the outgoing history first; no force push. |

### Updated continuation prompt

> Read AGENTS.md, IMPLEMENTATION.md, FEEDBACK.md and docs/web3-handover.md (including "Session log: 2026-12-06") without modifying the frozen files. FY owns Web3/Hedera on `fy`. HCS setup is applied and VERIFIED; never re-run `--apply` or delete `.env.hcs-setup/`. The HCS outbox, WEB-02 commit/reveal, SaucerSwap quote, autonomous guard and Web3Service adapter are committed. Next: the atomic daily budget reservation (agree storage with WY first), then the SaucerSwap swap builder and receipt verification once a separate trading account exists. Ask FY for explicit approval before any live swap. Check `.env.local` by key name only, never values. Keep execution flags off. Preserve the dirty startup files, and do not run `next dev` or `next build`. Make one small verified behavior per commit, and record evidence in FEEDBACK.

### 2026-12-06 — local topic configuration verified

The HCS topic configuration blocker above is resolved on FY's machine. Read-only reconciliation verified restricted topic `0.0.11750180` and message sequence 1 at `1796497591.959407432`. Node loaded the matching `HEDERA_TOPIC_ID` from the ignored `.env.local`. The opt-in live SaucerSwap quote test passed again. This checkpoint used read-only network calls. The next implementation dependency is WY's decision on atomic daily budget storage. Keep autonomous execution disabled pending that work and the separate trading signer.

### 2026-12-06 — WEB-04 unsigned SaucerSwap builder

FY deferred daily budget enforcement for this development stage. The remaining budget dependency applies to execution. The internal builder in `src/modules/web3/saucerswap/build.ts` prepares the native SDK call after checking the stored intent, quote and decision audit. It reads the trading account's EVM address and SAUCE association from the Testnet mirror, checks freeze/KYC state and sets the deadline to the earlier of quote and intent expiry. HBAR value is expressed in tinybars. See the [SaucerSwap V1 ABI](https://docs.saucerswap.finance/developers/v1/swap/swap-hbar-for-tokens.md).

Full suite 273 passed, 1 opt-in live test skipped. Strict typecheck and focused lint passed. The unsigned call is available for inspection and has no execution route. Next verify a receipt against the intended transaction, then use a separate funded trading account for live association checks and fee estimation before any approved swap.

### 2026-12-06 — WEB-05 SaucerSwap receipt reconciliation

The read-only `reconcileSaucerSwap` function checks the Testnet parent transaction and contract result against the original server reservation. It compares the payer, sender alias, router, tinybar value and complete calldata. Confirmation requires the recipient's net SAUCE transfers to meet the approved minimum. Missing or inconsistent observations return UNKNOWN. The service factory accepts an optional `loadSwapReservation(intentId)` dependency to supply the original trading alias, transaction ID, execution ID, approved intent and quote. Verification remains unavailable until the caller supplies that durable lookup.

Full suite 285 passed and one opt-in live test skipped. Strict typecheck and lint passed. Actual live swap receipt acceptance remains pending a separately funded trading account and an approved swap. Preserve the original reservation for later read-only reconciliation. The daily budget work remains deferred.

### 2026-12-06 — WEB-05 execution reservation storage

The Hedera service now defaults to loading the original swap reservation by intent ID from the existing MongoDB executions collection when verifying receipts. The internal store inserts an immutable snapshot using the existing unique indexes on intent ID, execution ID and network/transaction reference. A majority-acknowledged, journaled insert returns RESERVED. An identical repeat returns ALREADY_RESERVED for reconciliation. Changed terms, identifier collisions and uncertain writes block progression to signing. The optional lookup override remains supported.

Adapter tests cover reopening the store, concurrent duplicate claims, conflicting snapshots and a lost acknowledgement. Full suite 288 passed and one opt-in test skipped. Strict typecheck and lint passed. Live MongoDB restart/failover verification remains pending database configuration. Next connect a separate funded trader to read-only swap simulation and fee estimation. Autonomous execution and daily budget enforcement remain deferred.

### 2026-12-06 — MongoDB reservation recovery verified live

FY configured the URI locally. The opt-in test passed against the configured database using the application config loader and execution indexes. Two concurrent claims produced one reservation. A second MongoClient recovered the original after the first client closed, and a conflicting transaction reference was rejected. Cleanup confirmed the temporary collection was gone. This resolves the URI and live reservation recovery blockers. Database server failover, production collection initialization, a real signed forecast and live swap execution are separate checkpoints.

Re-run with Node 22: `AURA_MONGO_RESERVATION_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/mongodb-reservation.live.test.ts`. This explicitly opted-in check creates and removes its own randomly named collection.

### 2026-12-06 — Separate trader configured

Read-only Testnet mirror lookup resolved trading alias `0x5497bc241E85E9A442c23495A2c2B548dAcb9b30` to `0.0.11755482`. Local ECDSA public-key derivation matched its hollow alias. Observed balance was 100 testnet HBAR. The mirror returned no SAUCE association for `0.0.1183558`. The ignored local settings now use the native numeric trading ID. Audit payer remains a separate account. Next live checkpoint is a separately authorized, fee-capped SAUCE association, followed by read-only checks of the resulting native key and association. Previous spending authorization covered the audit topic setup only.

### Update: trading account configured (2026-12-06, later)

`.env.local` now has `HEDERA_TOPIC_ID`, `MONGODB_URI`, `HEDERA_AGENT_ACCOUNT_ID` and `HEDERA_AGENT_PRIVATE_KEY` (key names checked only).

- Trading account: `0.0.11755482`, ECDSA. It is separate from the audit payer and associated with SAUCE.
- Signer check: CURRENT_KEY_MATCH.

FY made two manual SaucerSwap UI swaps outside AURA. They are **not** AURA execution proof:

| Account | Transaction | Swap |
|---|---|---|
| Audit | `0.0.7314364@1796525308.116910491` | 100 HBAR to SAUCE |
| Trading | `0.0.7314364@1796525357.209503739` | 50 HBAR to SAUCE |

Their mirror child records show the receipt pattern the verifier should check: router call with HBAR value, WHBAR mint, WHBAR to the pair, SAUCE from the pair to the recipient.

In the "Still blocked" table above, the topic ID and trading-account rows are now cleared. This supersedes the "no SAUCE association" note in "Separate trader configured": the association now exists. MongoDB connectivity was verified separately; see "MongoDB reservation recovery verified live". To verify the trading key, clear the agent variables and map them into the base names:

`env -u HEDERA_AGENT_ACCOUNT_ID -u HEDERA_AGENT_PRIVATE_KEY HEDERA_ACCOUNT_ID=<agent id> HEDERA_PRIVATE_KEY=<agent key from env> node scripts/hedera/verify-signer.mjs`

Correction: the unsigned swap builder, receipt reconciliation and reservation store already exist (sections above), and FY deferred the daily budget. Next: Uniswap Sepolia lane, then one live capped SaucerSwap swap after FY's explicit approval.

### 2026-12-06 — F-03 / WEB-03 Uniswap Sepolia lane (code, no swap)

FY added `SEPOLIA_RPC_URL` and `UNISWAP_API_KEY`, and deferred the daily budget. New module `src/modules/web3/uniswap/`, one commit per piece:

| Commit | File | Purpose |
|---|---|---|
| `c7bfb78` | `quote.ts` | Quote |
| `e58234d` | `router-actions.ts` | Strict Universal Router decoder |
| `dd245cb` | `guard.ts` | User-lane guard |
| `bffd143` | `prepare.ts` | Unsigned swap builder |

**Scope.** Only native ETH -> USDC on Sepolia, through Universal Router 2.1.2. Native input means no ERC-20 approval or Permit2 signature.

**What the decoder accepts.** It accepts exactly `V4_SWAP[SWAP_EXACT_IN, SETTLE, TAKE]`, plus an optional ETH-refund `SWEEP`, and re-encodes every layer. The Trading API appends a fixed 22-byte `unix…` tag to calldata; only that exact tag is tolerated.

**Caps.** The proposed user-lane caps are 0.05 ETH and 100 bps.

**Live evidence.** A read-only live quote passed (0.001 ETH -> about 46.77 USDC). No swap has been signed or broadcast.

To re-run the live quote check:

`AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-quote.live.test.ts`

**Next steps:**
- Sepolia receipt verifier.
- Quote storage and `Web3Service` wiring, agreed with WY. The provider quote must be stored server-side next to the normalized quote, because `/swap` needs it unchanged.
- FY funds the signing MetaMask wallet with Sepolia ETH. `0x67F8…2579` has 0.
- One live user-signed swap, only after FY's explicit approval.

**Concurrent sessions.** Another session committed SaucerSwap work to this same branch and folder at the same time. Check `git log` before every commit, and prefer separate worktrees (AGENTS section 3).

### 2026-12-06 — WEB-03 receipt verifier, live route fixes, quote storage

**New commits:**

| Commit | File | What it does |
|---|---|---|
| `b87cfa9` | `uniswap/receipt.ts` | Sepolia receipt verifier: canonical block, at least 2 confirmations, decoded action, net USDC to the recipient of at least minOut |
| `dee17b8` | `router-actions.ts` | Accepts the v3 route, and shortens the provider's 30-minute deadline to the intent expiry |
| `96c2f61` | opt-in live test | Prepare plus Sepolia simulation, with no signing |
| `d7bc8ba` | `quote-store.ts` | Immutable quote store |
| `011e6cc` | `service.ts` | `getQuote` serves stored Sepolia quotes |

**Two live findings now handled:**
- The Trading API switches between v4 and v3 routes.
- `/swap` ignores the requested deadline.

The live simulation passed: the v3 route did not revert in `eth_call` from the funded `0x67F8…2579`, with estimated gas 362565. Nothing was signed.

To re-run the live simulation (the swapper needs Sepolia ETH):

`AURA_LIVE=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/live/uniswap-prepare-simulation.live.test.ts`

**Open, needs WY** (FEEDBACK contract notes 5–7):
- The session wallet for `prepareUserSwap`.
- Intent storage.
- Prepared-calldata persistence for Sepolia `verifyTransaction`.

**Still needs FY:** explicit approval of one user-signed swap, after a real audited decision exists. Daily budget enforcement remains deferred.

### 2026-12-06 — Live Uniswap Sepolia operator smoke swap (F-03 PASS)

At FY's instruction, exactly one real swap was run: 0.001 ETH -> USDC from FY's dev wallet `0x67F8…2579`.

| Item | Value |
|---|---|
| Transaction | `0xf1f1a838367ada6248ff08a721287caef7b7bb38b2fb9abbaaf4c2a4f1b5fbe0` |
| Block | 12279882 |
| Route | v3 |
| USDC received | 46.760284 (minimum was 46.292907) |
| Gas | about 0.00022 ETH |

`verifyUniswapReceipt` returned CONFIRMED, and an independent RPC read matched it.

This is an operator smoke test approved by FY, **not** AURA-approved execution. WEB-03 acceptance still needs a real audited decision and a MetaMask-signed swap through the app.

The test is `tests/live/uniswap-swap.live.test.ts`:
- It needs both `AURA_LIVE_SWAP=1` and the expected address.
- It journals to the ignored `.env.uniswap-smoke/attempt.json` before broadcasting.
- An existing journal blocks any repeat. Do not delete it to force a retry. A new swap needs new explicit approval.

### 2026-12-06 — Autonomous lane end-to-end and all eight Web3Service methods

What was built (commits on `fy`, oldest first):

| Commit | Change |
| --- | --- |
| `7897b07` | `agent-limits.ts`: configurable autonomous limits with hard testnet ceilings |
| `3ddbbdb` | SaucerSwap builder sets gas limit, max transaction fee, one attempt and a fixed transaction ID; guard-free `prepareSaucerSwapCall` split out |
| `31ad8dc` | SaucerSwap receipt accepts the payer's long-zero sender, as the live mirror reports it |
| `05864d6` | `budget-store.ts`: atomic, fee-inclusive daily budget per trading account per UTC day |
| `021c662` | `execute.ts`: guarded executor with SDK signer, reserve-before-sign and reconcile-only retries |
| `331a7a0` | `decision-audit.ts` (VERIFIED HCS decision lookup) and `uniswap/prepared-store.ts` |
| `f970280` | `uniswap/lane.ts`: prepare once per intent; verify against the stored calldata |
| `9113181` | `service.ts`: all eight methods wired; `createLiveWeb3Service` and `createConfiguredWeb3Service` |
| `acabc45` | Opt-in live MongoDB race test for the budget |
| `7088ce3` | Opt-in, journaled 1 HBAR autonomous operator smoke swap |

Live evidence:

- **Autonomous operator smoke swap (Hedera Testnet), authorized by FY.**
  - Tx `0.0.11755482@1796531318.172794718`, consensus `1796531323.143863136`, result SUCCESS.
  - EVM hash `0x54eef4c246345621f63f260c94b4963f0f34d40dfd348952873a1199b7449798`.
  - 1 HBAR in; 55,175,906 raw SAUCE out (55.175906 SAUCE; quote expectedOut 55,175,906, minOut 54,624,146).
  - Gas limit 400,000, gas used 143,879. Fee charged 24,459,430 tinybars (0.2446 HBAR) against a 5 HBAR cap.
  - `reconcileSaucerSwap` returned CONFIRMED. An independent mirror balance read matched: SAUCE +55,175,906, HBAR 48.6069 → 47.3623.
  - This used the real builder, signer and reconciler with the configured limits, but **bypassed the guard**. It is an operator smoke test, not WEB-05 acceptance. No policy decision or HCS event authorized it. Its expectations were held in memory only, never written to MongoDB.
  - The journal `.env.saucerswap-smoke/attempt.json` (mode 0600, ignored) blocks a repeat. Do not delete it.
- **Daily budget on the real MongoDB deployment.** Two clients raced 12 concurrent 5-HBAR claims against a 20 HBAR limit in a temporary collection that had the real `executions` indexes. Exactly 4 won and 8 were refused. A repeat claim returned ALREADY_RESERVED, and the total was 20 HBAR in one document. The collection was dropped afterwards. The test ran twice; both passed.

Testing limits (in FY's ignored `.env.local`; not secret):

| Variable | Default | Ceiling | Local testing value |
| --- | --- | --- | --- |
| `AURA_AGENT_MAX_SWAP_TINYBARS` | 500,000,000 (5 HBAR) | 10,000,000,000 (100 HBAR) | 1,000,000,000 (10 HBAR) |
| `AURA_AGENT_DAILY_LIMIT_TINYBARS` | 2,000,000,000 (20 HBAR) | 50,000,000,000 (500 HBAR) | 10,000,000,000 (100 HBAR) |
| `AURA_AGENT_MAX_SLIPPAGE_BPS` | 100 | 1000 | 300 |
| `AURA_AGENT_GAS_LIMIT` | 300,000 | 2,000,000 | 400,000 |
| `AURA_AGENT_MAX_TX_FEE_TINYBARS` | 200,000,000 (2 HBAR) | 2,000,000,000 (20 HBAR) | 500,000,000 (5 HBAR) |
| `AURA_AGENT_KILL_SWITCH` | false | — | false |

Rules: the daily limit must be at least max swap plus max fee. An invalid or over-ceiling value closes the autonomous lane, but the other lanes keep working. Hedera charges at least 80% of the gas limit, so a higher gas limit raises every swap's fee. A real swap used about 144k gas, so 300k–400k is enough. The budget counts amount plus the maximum fee, and reservations are never released.

### Web3Service function reference (for WY)

**Initializer.** `createConfiguredWeb3Service(config: ServerConfig, env = process.env, options?)` in `src/modules/web3/service.ts`. It is synchronous and does not connect to MongoDB until a lane is used. P1 wiring in `src/lib/services.ts` (FY has not edited it):

```ts
import { createConfiguredWeb3Service } from "@/modules/web3/service";
// inside createServiceRegistry, using the config it already loads:
web3: overrides.web3 ?? createConfiguredWeb3Service(config, overrides.env ?? process.env),
```

- Every lane needs `MONGODB_URI`. Without it, all eight methods throw `ServiceUnavailableError`.
- `ensureDatabaseIndexes` must have run. The stores rely on `uniq_event_id`, `uniq_prediction_id`, `uniq_quote_id`, `uniq_execution_id`, `uniq_intent_id` and `uniq_network_tx_ref`.
- Each lane is enabled only by its own configuration and otherwise fails closed with a reason. Error messages never include secret values.
- Execution flags come from `ENABLE_TESTNET_EXECUTION` and `ENABLE_AUTONOMOUS_EXECUTION` (default off). They are read per call from the config snapshot; `options.flags` can supply a live reader.
- The return type is `AuraWeb3Service`, which is assignable to the shared `Web3Service`.
- `createLiveWeb3Service(params)` is the lower-level builder used by tests and scripts.

| # | Method | Inputs | Output | Prerequisites | Errors | Status |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `getQuote(request)` | `TradeRequest`. Sepolia: native ETH → USDC, `USER_SIGNED`. Hedera: HBAR → SAUCE, `AGENT_AUTONOMOUS` | `SwapQuote` (LIVE, 30 s TTL), already stored in `quotes` | Sepolia: `UNISWAP_API_KEY`. Hedera: `HEDERA_AGENT_ACCOUNT_ID`, different from the payer | `UniswapQuoteError` / `QuoteError` (`UNSUPPORTED`, `UNAVAILABLE`, `NO_LIQUIDITY`, `INCONSISTENT`); `QuoteStoreError("CONFLICT")`; `ServiceUnavailableError` | Both provider quotes LIVE (read-only); service routing and quote store UNIT (the store has not been written live yet) |
| 2 | `commitPrediction(prediction)` | `SignedPrediction` (LIVE, ENS-signed) | `CommitmentReceipt` | HCS: `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY`, `HEDERA_TOPIC_ID` | `CommitmentError` (`INVALID_PREDICTION`, `NON_LIVE`, `DEADLINE_PASSED`, `CONFLICT`, `PENDING`, `LATE_COMMIT`); `ServiceUnavailableError` | UNIT. Needs a real ENS-signed forecast (P2) |
| 3 | `recordDecision(decision)` | `PolicyDecision` with `provenance: "LIVE"` | `AuditReceipt` (VERIFIED on the mirror) for event `decision-finalized:<investigationId>` | HCS config | `ZodError`; `ServiceUnavailableError` (non-LIVE or no HCS); `AuditPendingError` (submitted, mirror not indexed yet: reconcile later, never resubmit) | UNIT. First real event is INT-01 |
| 4 | `prepareUserSwap(intent, { sessionAddress })` | `ApprovedTradeIntent` (Sepolia, `USER_SIGNED`) and the signed-in session wallet | `[UnsignedTransaction]` to the Universal Router, stored once per intent. A repeat returns the same transaction | `UNISWAP_API_KEY`; `ENABLE_TESTNET_EXECUTION=true`; stored quote by `quoteId`; VERIFIED `DECISION_FINALIZED` event by `auditProofRef`; session wallet equals `actor` | `UniswapPrepareError` (`BLOCKED` with `violations`, `UNAVAILABLE`, `UNSAFE_TRANSACTION`); `ServiceUnavailableError`; conflicting-prepared-swap `Error` | UNIT. The builder and decoder underneath are LIVE (Uniswap smoke swap) |
| 5 | `executeAgentSwap(intent)` | `ApprovedTradeIntent` (Hedera, `AGENT_AUTONOMOUS`, actor = trading account) | `ExecutionReceipt`: `CONFIRMED`, `REVERTED`, `FAILED` or `UNKNOWN`. A repeat for the same intent only reconciles | `HEDERA_AGENT_ACCOUNT_ID` and `HEDERA_AGENT_PRIVATE_KEY` (ECDSA, separate from the payer); both flags true; kill switch off; valid limits; stored SaucerSwap quote; VERIFIED decision event; budget room | `AgentExecutionError` (`BLOCKED` with `violations`, `BUDGET_EXCEEDED`); mirror lookup or expiry `Error` before reservation; `ServiceUnavailableError` | UNIT on the guarded path. Builder, signer, budget store and reconciler are LIVE (operator smoke, race test) |
| 6 | `verifyTransaction(network, txId, intentId)` | Sepolia: tx hash. Hedera: SDK transaction ID | `ExecutionReceipt` | Sepolia: `SEPOLIA_RPC_URL` and a prepared swap stored for the intent. Hedera: a stored reservation with that transaction ID | `ServiceUnavailableError` (no lane, no stored record, or ID mismatch); `Error` for a malformed hash | Sepolia verifier LIVE (smoke); Hedera reconciler LIVE (smoke); service routing UNIT |
| 7 | `revealPrediction(predictionId)` | Prediction ID | `VerificationResult` | HCS config; stored commitment; deadline passed | `CommitmentError` (`NOT_FOUND`, `REVEAL_TOO_EARLY`, `NOT_COMMITTED`, `PENDING`); `ServiceUnavailableError` | UNIT |
| 8 | `recordEvaluation(result)` | `EvaluationResult` with `provenance: "LIVE"` | `AuditReceipt` for `outcome-evaluated:<id>` or `expired-unrevealed:<id>` | HCS config | As for `recordDecision` | UNIT |

**Shared-contract dependencies that need WY's approval.** FY has not changed any of these files: `src/shared/**`, `src/lib/**`, `docs/interfaces.md`.

1. **`prepareUserSwap` session parameter (contract note 5).** The shared `Web3Service.prepareUserSwap(intent)` has no session wallet, so the guard cannot bind the swap to the signed-in user. FY added an optional second parameter, `{ sessionAddress }`, on `AuraWeb3Service`. It stays assignable to `Web3Service`, and without it preparation is BLOCKED. Decision needed: adopt `prepareUserSwap(intent, { sessionAddress })` in `src/shared/interfaces.ts` and `docs/interfaces.md`, or have routes depend on `AuraWeb3Service`.
2. **`executions` collection shared by four record kinds.** The kinds are `SAUCERSWAP_RESERVATION_V1`, `AGENT_DAILY_BUDGET_V1` (synthetic `budget:<account>:<day>` IDs), `UNISWAP_PREPARED_V1`, and any future P1 execution state. All of them fit the existing unique indexes. Decision needed: accept this, or provide dedicated collections.
3. **Approved-intent storage (contract note 6).** `executeAgentSwap` and `prepareUserSwap` trust the intent object their caller passes, and the guard then binds it to the stored quote and the VERIFIED decision event. Decision needed: whether P1 stores intents server-side and passes them by ID, so a route can never forward client-built intents.
4. **Prepared-calldata persistence (contract note 7).** Resolved inside Web3 with `uniswap/prepared-store.ts`. Needs only acknowledgement.
5. **Readiness flag mismatch.** `getIntegrationReadiness().saucerswap` requires `SAUCERSWAP_API_KEY`. The SaucerSwap lane uses no API key: it reads the mirror and the router contract directly. Decision needed: drop that requirement in `src/lib/config.ts` (WY's file).
6. **Factory wiring.** One line in `src/lib/services.ts`, shown above.

Next steps:

1. WY: wire the initializer and decide items 1–3 and 5.
2. P1: create the first real `DECISION_FINALIZED` event (INT-01).
3. FY: with explicit approval, run one guarded `executeAgentSwap` from that real decision for WEB-05 acceptance, and one MetaMask-signed `prepareUserSwap` swap for WEB-03.
