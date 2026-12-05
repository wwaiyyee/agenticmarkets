# AURA Day 1 Feasibility Gate (`F-01` – `F-05`)

Live smoke checks must be verified against real testnet/provider credentials before locking adapter internals.

| ID | Owner | Status | Scope | Notes / Next Action |
|---|---|---|---|---|
| `F-01` | WY (P1) | `BLOCKED` | Node `22.23.4`, Next `15.5.29`, RainbowKit wallet config, auth routes, MongoDB/OpenAI/Workflow smoke | Root build, lint, typecheck, and unit/contract tests pass. Live MongoDB, OpenAI structured call, Vercel Workflow short sleep, and browser wallet signing smoke remain `NOT RUN` pending credentials. |
| `F-02` | FY (P2) | `TODO` | ENSv2 Sepolia parent/subname registration, isolated resolvers, historical block lookup | Pending FY kickoff smoke. |
| `F-03` | Wendy (P3) | `TODO` | Uniswap Trading API Sepolia credential, liquid pair quote, router/ABI check | Pending Wendy kickoff smoke. |
| `F-04` | Wendy (P3) | `TODO` | Hedera Testnet HCS topic submit + mirror read, SaucerSwap quote/router/token association | Pending Wendy kickoff smoke (`SKILL-01` prerequisite). |
| `F-05` | WY + Wendy | `TODO` | Deterministic price source & observation rules for selected pairs | Depends on `F-03` / `F-04`. |


## 2026-12-05 foundation follow-up

The local `.env` has no nonempty MongoDB/auth, OpenAI, Sepolia/ENS, Uniswap or HCS settings among the required keys checked. Only presence was inspected; no credential values were printed. F-01 remains BLOCKED for live database/login/OpenAI/Workflow acceptance. This session did not run paid model calls, wallet prompts, on-chain writes or deployments. Next step: configure required credentials, complete WY's live F-01 checks, obtain public-contract review, and let FY/Wendy complete their assigned feasibility lanes.

The installed Node/npm versions are 22.23.4/10.9.9. Clean-install and full-check results for this session are recorded in the dated `FEEDBACK.md` entry. Local unit tests and successful builds are not evidence of live provider compatibility. Workflow/LangGraph/OpenAI are not installed or wired yet; durable sleep/restart requires actual SDK integration and local/preview evidence before AI-05 acceptance.
