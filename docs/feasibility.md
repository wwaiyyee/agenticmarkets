# AURA Day 1 Feasibility Gate (`F-01` – `F-05`)

Live smoke checks must be verified against real testnet/provider credentials before locking adapter internals.

| ID | Owner | Status | Scope | Notes / Next Action |
|---|---|---|---|---|
| `F-01` | WY (P1) | `IN_PROGRESS` | Node `22.23.4`, Next `15.5.12`, RainbowKit wallet config, auth routes, MongoDB/OpenAI/Workflow smoke | Root build, lint, typecheck, and unit/contract tests pass. Live MongoDB, OpenAI structured call, Vercel Workflow short sleep, and browser wallet signing smoke remain `NOT RUN` pending credentials. |
| `F-02` | FY (P2) | `TODO` | ENSv2 Sepolia parent/subname registration, isolated resolvers, historical block lookup | Pending FY kickoff smoke. |
| `F-03` | Wendy (P3) | `TODO` | Uniswap Trading API Sepolia credential, liquid pair quote, router/ABI check | Pending Wendy kickoff smoke. |
| `F-04` | Wendy (P3) | `TODO` | Hedera Testnet HCS topic submit + mirror read, SaucerSwap quote/router/token association | Pending Wendy kickoff smoke (`SKILL-01` prerequisite). |
| `F-05` | WY + Wendy | `TODO` | Deterministic price source & observation rules for selected pairs | Depends on `F-03` / `F-04`. |
