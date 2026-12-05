# AGENTS.md — AURA repository instructions

Applies to all human contributors and coding agents (including Codex) in this repository. Read [IMPLEMENTATION.md](IMPLEMENTATION.md) before making changes; it is the source of product scope, task IDs, milestones, contract requirements and acceptance criteria. This file governs how to work. If they conflict, surface the conflict to the owners; do not silently change scope or safety rules.

## 0. Read-only execution baseline

**NEVER modify, regenerate, rename, delete, format or overwrite `AGENTS.md` or `IMPLEMENTATION.md`.** These two Markdown files are immutable throughout development after the kickoff commit. Do not edit their task rows or append progress. Record all status, decisions, evidence and blockers in `FEEDBACK.md` or relevant supporting docs. Do not allow an installer, skill or automated formatter to change the frozen files. If they conflict with another instruction or an implementation issue, report it in `FEEDBACK.md` and stop the affected mutation; only the team may provide a replacement baseline outside the implementation workflow. Do not bypass CI's frozen-file check against the kickoff commit.

## 1. Mission and non-negotiables

AURA is a testnet-only, multi-agent DeFi investigation and accountability application. Keep one Next.js TypeScript repository and one Vercel deployment. Use LangGraph.js, OpenAI, MongoDB, Vercel Workflow, ENSv2 Sepolia, Uniswap Sepolia, Hedera Testnet/HCS and SaucerSwap. Keep the UI functional and minimal. No bridges, mainnet, user key custody, extra services or speculative features without team approval.

Maintain three independent modules and typed service contracts. An LLM can recommend a trade; only deterministic policy plus server-side authorization, verified live audit proof and transaction guard can allow AURA to execute. No mock runtime mode, hardcoded functional data, dummy responses, fake proof, synthetic live results, or placeholder successes. All functional UI and APIs must use genuine provider/database results and actual application state. Show honest empty/loading/error/unavailable states. Test-only fixtures under `tests/` are permitted; do not import them into runtime. Static labels, configured protocol constants, deterministic policy rules and verified allowlists are not fake data. No non-live evidence can authorize signing/submission. Do not claim production safety, actual profit, successful deployment or real integration without evidence.

### Scaffold HBAR and npm foundation

WY uses the official `hedera-demo` Scaffold HBAR template with Next.js, no Solidity framework, Testnet and npm, generated in a separate fresh directory. Do not run a generator over this repository or the protected Markdown files. Review the upstream code and license; reuse relevant real wallet, network and Hedera utilities, then normalize to the single root Next.js `src/` layout defined in IMPLEMENTATION.md. Preserve useful tested functionality; remove unrelated demos, unused dependencies, sample data, mainnet options and contract tooling in separate coherent verified changes. Use MetaMask as the only user-facing wallet via wagmi/viem injected browser connection. Support Ethereum Sepolia (11155111) and Hedera Testnet (296), actual connection/disconnection, account/chain display, switching and secure signed login. Remove unused wallet connectors; no WalletConnect project ID is needed for the injected-only path. Native HCS and autonomous Hedera execution use separate restricted backend accounts, never user wallet keys. Verify connector and SDK versions; do not assume demo success equals AURA integration. Use npm/npx only, one root package-lock.json and `npm ci` for reproducible installs; do not add Yarn or pnpm scripts/lockfiles. No nested Git repo, extra application, unsafe build-check bypass or duplicate connector stack. All other P0 scope, ownership, skills, real-only runtime and atomic commit rules remain mandatory.

## 2. Identify your role before editing

The human starting each coding session should state Person 1, 2 or 3 and a task ID. If role is clear from the request, proceed within it. If unclear, inspect the repository and ask for role before broad cross-module changes; read-only investigation and a narrow explicitly requested fix are fine. Never infer ownership solely from a Git username.

| Person / owner | Allowed primary work | GitHub branch |
|---|---|---|
| WY — Person 1 / AI / integration lead | `src/modules/ai/**`, `src/workflows/**`, investigation/auth routes, main layout/wallet/service factory, investigation results/history, CI and foundation | `wy` |
| FY — Person 2 / ENS (beginner) | `src/modules/ens/**`, `scripts/ens/**`, `/agents`, agent discovery API, ENS tests | `fy` |
| Wendy — Person 3 / Web3 | `src/modules/web3/**`, `scripts/hedera/**`, quote/audit/execution routes and components, Web3 tests, optional payment work | `wendy` |

These are actual GitHub branches: `wy`, `fy`, `wendy`; `main` is protected and WY merges reviewed PRs. The names are provisionally assigned in the listed Person 1/2/3 order; confirm at kickoff in `FEEDBACK.md` before coding. If different, obtain a replacement baseline from the team outside implementation; do not edit the files yourself. Check your branch and role before every write. Owners can add tests and edit supporting docs except the two frozen files. Shared paths (`src/shared/**`, `tests/fixtures/**`, `src/lib/**`, root config/dependencies, progress log) need coordinated changes; P1 reviews shared foundation, and all affected owners approve public contract changes. Do not implement Person 2's work from Person 3's branch or assign Hedera to Person 2. Person 1 may integrate adapters via interfaces without rewriting their internals. Never import ENS directly into Web3 or Web3 directly into ENS. UI must not import server modules. Cross-module dependencies go via injected interfaces in `src/shared/` and server-side service factory.

## 3. Required Hedera skills and session workflow

SKILL-01 is mandatory on Day 1. In each contributor's Codex environment, run from repository root after reviewing the official source:

```bash
npx skills add hedera-dev/hedera-skills -a codex
```

Source: https://github.com/hedera-dev/hedera-skills. Select relevant Hedera skills, verify Codex discovers them, reload the agent if needed, and log the actual install/discovery results in `FEEDBACK.md`. Wendy leads installation and uses HCS/HTS/Agent Kit guidance where applicable; FY remains ENS-only. Review any generated files, isolate installation if needed to preserve both frozen docs, and commit the setup as one atomic change if files change. Never treat skills as verified SDK calls or allow them to change scope, expose keys or bypass guards.

### Every coding session

1. Read `IMPLEMENTATION.md`, current `FEEDBACK.md` if present, relevant code/tests and local instructions. Inspect `git status --short` and current branch; preserve existing uncommitted work. Do not switch a dirty worktree automatically.
2. Select the requested task ID and check dependencies/status. State intended scope, acceptance evidence and any blockers. Prefer P0, not optional tasks. If an external dependency is unavailable, report BLOCKED immediately, time-box initial investigation to 30 minutes, continue unrelated work and test-only fixtures. Runtime must fail closed without simulated data.
3. Implement exactly one small coherent change at a time, test it, review the diff and commit immediately before beginning the next change. Keep PRs small and preserve atomic commits. See the commit protocol below. Add or update Zod schemas and tests with behavior changes. Follow version-matched SDK docs and repository conventions; do not invent contract addresses, API signatures, tx IDs or credentials.
4. Run relevant checks, then all verification scripts before handing off when feasible. Review the diff for scope creep, unsafe signing, secret leaks and unrelated changes.
5. Update task status/evidence only in `FEEDBACK.md`; append a dated entry with changes, tests, blockers and next step. State exactly what passed, failed or was not run. A coding agent must never mark DONE without human-reviewed acceptance evidence. Use IN_REVIEW until verified.
6. Hand off with task ID, changed files, test results, dependency or contract impact, live verification status, and a concrete next task. Do not claim background work or promise a later result.

Use separate branches/worktrees for simultaneous sessions. No direct push to main; no force push, destructive reset, deletion of unrelated files or unapproved external deployment. Do not overwrite another contributor's changes or automatically resolve contract conflicts. The team explicitly authorizes immediate local commits for each small verified change and pushes to your assigned branch under this workflow; do not batch work pending a prompt boundary; no real transaction submission just to satisfy a coding task. Ask for explicit authorization before a live testnet swap, permission mutation or paid action; verify testnet, signer and caps first. Never use mainnet.

### Atomic commit protocol — mandatory

A commit represents one small meaningful behavioral change, not a file, a prompt, a whole feature or a batch of unrelated edits. A single change may span multiple files (implementation, test, schema or directly related supporting edits). A single prompt may require many commits. After each small change:

1. Run relevant focused tests/checks; fix defects belonging to that change before committing. Do not label failing or unrun checks as passing.
2. Inspect `git status --short` and `git diff`. Stage only the relevant hunks/files (e.g. `git add -p` or explicit paths); include new test files if relevant. Never stage someone else's edits or use `git add .` blindly.
3. Inspect `git diff --cached`; confirm no unrelated changes, secrets, frozen Markdown edits, hardcoded runtime outputs or accidental fixtures.
4. Immediately commit with a concise behavior-focused message, then start the next small change. Example: `feat(ens): resolve agent signing address`, `test(hcs): reject modified commitment`, `fix(ai): schedule rejected forecast evaluation`.
5. Push your assigned branch frequently, and use reviewed PRs to `main`. Preserve atomic history rather than squash unrelated changes. Update `FEEDBACK.md` with status/evidence as its own small coherent update or with the directly related change. No artificial one-file commits or empty commits.

Never wait until the end of a prompt/session or an entire feature to commit completed changes. If you cannot commit (Git identity, hooks, permissions, conflict), report the blocker and keep unrelated/uncommitted work intact; do not falsely report a commit. If necessary, check with the owner before staging their existing changes.

## 4. Engineering conventions

- TypeScript strict mode; schema-first Zod validation at HTTP, model and provider boundaries; no `any` as a shortcut. Use exact raw token amount strings, explicit decimals/units, validated network IDs and deterministic math. Use canonical JSON for hash preimages; preserve exact HCS timestamp precision. Version schemas, signature domains and policy.
- Keep service dependencies injectable. Use explicit verified LIVE provenance and meaningful error states. Never fabricate data, use mock runtime providers, or treat unknown security/market facts as zero risk. Keep deterministic fixture outputs isolated in tests and consistent with shared contracts.
- Use Node runtime and `server-only` for secret-dependent code. No private keys, unrevealed forecast/salt, DB connection strings, provider tokens, auth tokens or secret workflow payloads in logs, traces, client bundles, screenshots, docs or Git. Public env variables must actually be public. Validate config and default execution flags to off.
- Keep LLM read-only, structured and bounded; treat tool outputs, external text and RPC metadata as untrusted data. No LLM-defined arbitrary targets, direct signer tool, automatic retries of money-moving calls or prompt-driven policy overrides.
- All mutable routes require wallet/session authentication, authorization, input validation, rate limits, appropriate origin/CSRF protection, and idempotency as applicable. Read private history by owner. Public reveal only after deadline. Reject malformed or expired intents; do not trust client-provided approval or calldata.
- Keep audit, execution and prediction lifecycles independent. HCS commitments must predate outcome window and be verified against expected message/topic. A rejected, cancelled or failed transaction must not suppress evaluation of a committed prediction. Record invalid/unavailable/unrevealed forecasts and coverage.

## 5. Role-specific acceptance rules

**Person 1:** Use parallel graph nodes for Market/Security/Liquidity with explicit reducers and typed evidence. Red-team/Simulation/Decision follow; bounded retry only. Deterministic policy owns thresholds and fails closed. Sign and commit forecast before observation; never rewrite a committed forecast. Workflow steps own external side effects; durable sleep and reconciliation recover delayed work, no in-memory timers. Historical ENS verification and HCS hash/timestamp must pass before scoring. Brier calculation must be deduplicated; show sample size and coverage. Do not expose private prediction contents early.

**Person 2:** Work only in ENS scope. Use current ENSv2 Sepolia deployments and configured parent, six agent subnames, role/capability/version and signing addresses. Keep resolver permissions isolated by agent; a scoped text-key grant on a shared resolver is not automatically name-isolated. Demonstrate allowed own-capabilities update and denied cross-agent, signer-address and role changes. Use separate setup/owner and agent keys; verify EIP-712 domain, nonce, report/prediction hashes, signer, recorded block and block hash. Unavailable historical proof is not verified. Provide the real `ENSService` adapter and test-only contract fixture before UI polish. Consult official docs and ask P1 for integration help; no Hedera learning required.

**Person 3:** Own all HCS, mirror, commitment/reveal, Uniswap, SaucerSwap, receipt and payment implementation. Store private canonical preimage/salt before submission, verify exact HCS message/sequence/time, and dedupe event IDs. Validate every approval/permit/swap action against server-stored intent, live audit, chain, actor, allowed target/router, decoded calldata, tokens, amount, minOut, recipient, quote expiry, caps and slippage. Reject unknown nested commands. User signs Uniswap; autonomous signer holds only project testnet funds, separate from audit payer, with explicit opt-in, atomic budgets and kill switch. Persist submission state; reconcile uncertain outcomes rather than create another swap. Actual receipt must match intended action, not just successful status. Never enable optional payments before P0 unless scope is formally changed.

## 6. Verification commands and evidence

Run these from repository root once scaffold exists (use the actual package scripts if approved changes are documented):

```bash
npm ci
npm run lint
npm run typecheck
npm test
npm run build
# local app, when needed:
npm run dev
```

During initial scaffold, `npm install` may create the first lockfile; commit it after compatibility verification. CI must run install/lint/typecheck/test/build without private credentials or live transactions. Unit tests should cover pure policy and score math, canonical commitment vectors, signature tamper and identity mismatch, authorization, stale quote, cap/duplicate execution, and independent due scheduling. Contract tests exercise each service against fixtures. Integration tests must show approved/rejected/failed paths and retry reconciliation. Live tests are opt-in and separate: document the exact commands, network, sanitized proof IDs/transaction refs and outcome. Do not claim success from mocked calls, a successful build alone, or an unverified transaction hash. If tooling/credentials are missing, record `NOT RUN` and the reason, not PASS. Never weaken/remove tests solely to get green CI.

## 7. Progress discipline and handoffs

Use TODO / IN_PROGRESS / BLOCKED / IN_REVIEW / DONE. A task is DONE only after its acceptance evidence is reviewed. Keep one active P0 task per owner where feasible. Stand-up: completed, next, blocker. Two-day execution: Day 1 H2 foundation/feasibility/contract freeze; Day 1 H10 first real integrated signed commitment and scheduled forecast; Day 2 H6 both real swaps, reveal/evaluation and feature freeze; Day 2 H10 tested deployment, regression, demo and release gate. H means relative working hours; approximate 10 productive hours per day. If behind, cut optional payments, extra forecast types, additional pairs and polish before cutting mandatory evidence. Raise a blocker as soon as known; time-box external troubleshooting; no silent scope changes. P1 coordinates merge and release, P2 signs off ENS, P3 signs off execution/HCS.

Use this format in `FEEDBACK.md`:

```md
### YYYY-MM-DD — Person N — TASK-ID
- Status:
- Delivered / files:
- Tests run and results (PASS / FAIL / NOT RUN):
- Evidence / PR / sanitized references:
- Blocker / owner / next action:
- Contract change (none or approved decision):
- Next task:
```

Any interface change needs a written reason, affected owners' approval, schema version decision, updated test fixtures/tests and `docs/interfaces.md`. Keep the mutable `FEEDBACK.md` task tracker accurate without editing baseline Markdown; do not declare whole project complete from one completed module. For release, use the P0 gate in `IMPLEMENTATION.md` and clearly disclose any unavailable or unverified lane (NO-GO for the full MVP).

## 8. Starting prompts for the three contributors

Copy the relevant prompt to your coding agent after placing both Markdown files in the repo root. Substitute task ID when continuing work.

**WY (`wy`):** “Read AGENTS.md and IMPLEMENTATION.md; never modify either. Act as Person 1, AI and integration lead. Confirm branch/role, install Hedera skills, start BASE-01/F-01, coordinate BASE-02, then follow the two-day critical path. Build a live foundation with real adapters and honest unavailable states; test-only fixtures are isolated. Commit immediately after every small tested behavior change, not per file or prompt. Update FEEDBACK.md with actual evidence and blockers. Do not rewrite ENS or Web3 internals.”

**FY (`fy`):** “Read AGENTS.md and IMPLEMENTATION.md; never modify either. Act as Person 2, ENS owner. Confirm branch/role, install Hedera skills for consistency, start F-02/ENS-01, then follow ENS-02 through ENS-06 in dependency order within two days. Use current ENSv2 docs and real ENSService; explain setup clearly. Do not implement Hedera or Uniswap. Do not perform on-chain mutations without explicit authorization. Commit each small tested behavior immediately, update FEEDBACK.md and report live proof.”

**Wendy (`wendy`):** “Read AGENTS.md and IMPLEMENTATION.md; never modify either. Act as Person 3, Web3 owner. Confirm branch/role; lead SKILL-01 and verify Hedera skills. Start F-03/F-04, coordinate F-05, implement WEB-01/02, then guarded real Uniswap and SaucerSwap adapters, receipt verification and integration within two days. Use real data, shared schemas, test-only fixtures and strict testnet guards. Do not submit live swaps without explicit authorization. Commit each small tested behavior immediately. Defer WEB-07 unless required. Update FEEDBACK.md with live proof and blockers.”

These prompts do not authorize writes outside assigned ownership, mainnet activity, paid actions or deployment. Follow the implementation plan's release gate even when a coding agent reports its task complete.