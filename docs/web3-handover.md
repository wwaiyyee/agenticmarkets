# FY Web3/Hedera handover

Updated 2026-12-06, Asia/Kuala_Lumpur. This is a continuation guide, not a completion or release sign-off. See `FEEDBACK.md` for chronological evidence and `docs/hedera-stages.md` for the agreed stages.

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
