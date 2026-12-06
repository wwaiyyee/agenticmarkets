# AURA

**AI Financial Decision Accountability Network.** Six AI agents check a proposed DeFi swap before anyone trades. Every opinion they give is signed, every forecast is recorded publicly before the outcome is known, and every forecast is scored later. You can always see *who* said what, *when* they said it, and *whether they were right*.

> **Testnet only.** AURA runs on Hedera Testnet and Ethereum Sepolia. It never uses mainnet and never holds your private keys. It shows accountability, not investment advice or guaranteed profit.

---

## The problem

AI trading agents are easy to build and hard to trust. When an agent says "this swap is safe", you usually cannot tell:

- **who** actually made the call,
- whether the reasoning was **changed afterwards**,
- whether that agent has **ever been right before**.

AURA answers all three with on-chain evidence.

## How it works

```
You propose a swap ──► Six agents investigate ──► Policy decides ──► You approve ──► Guarded swap
                              │                         │                │
                        signed reports          forecast + decision    receipt checked
                       (ENS identities)        recorded on Hedera      against the plan
                                                        │
                                          ~20 min later: forecast scored (Brier)
```

1. **Propose a swap.** Connect MetaMask, sign in, and pick a testnet swap (for example 1 HBAR → SAUCE on Hedera Testnet).
2. **Six agents investigate.** The Market, Security and Liquidity agents work in parallel on live data. The Red-team then challenges their findings, the Simulation agent stress-tests the trade and the Decision agent sums up.
3. **Each report is signed.** Every agent has its own ENS name (such as `market.wendy123.eth`) and signing key. Anyone can check that a report really came from that agent and was not edited.
4. **The forecast is locked in first.** The Market agent's price forecast is committed to **Hedera Consensus Service (HCS)** *before* the outcome window starts, so it cannot be rewritten later.
5. **A fixed rulebook decides, not the AI.** A deterministic policy turns the reports into **LOW RISK / REVIEW / REJECT** with clear reasons. AI can recommend a trade; only the policy plus your approval can allow one.
6. **You approve, and the decision is recorded.** Your decision goes to HCS, then the swap runs only if every safety check still passes.
7. **The forecast is scored later.** After the window closes, AURA reveals the forecast, checks it against the real price and records a **Brier score**. That score builds each agent's public track record on the **Agents** page.

## The six agents

| Agent | What it checks |
|---|---|
| **Market** | Price trend and volatility; makes the forecast that gets scored |
| **Security** | Token and contract risk signals |
| **Liquidity** | Pool depth and how much the price would move |
| **Red-team** | Argues against the others and flags anything unproven |
| **Simulation** | Stress-tests the trade under bad conditions |
| **Decision** | Combines everything into a final recommendation |

The agents use deterministic, rule-based models; the market forecast comes from a statistical volatility baseline, not a trained AI model. OpenAI is optional, and the full flow works without it.

## Two swap lanes

| Network | DEX | Who signs the swap |
|---|---|---|
| **Hedera Testnet** | SaucerSwap | AURA's own restricted agent account, using project testnet funds only, after you approve |
| **Ethereum Sepolia** | Uniswap | **You**, in MetaMask. AURA prepares the transaction and checks it |

## Architecture

Everything runs as **one Next.js app**: the web pages and the server live in the same project. The diagram shows how a swap request moves through the system.

```mermaid
flowchart TB
  subgraph USER["👤 User"]
    MM["MetaMask wallet<br/>Hedera Testnet · Sepolia"]
    UI["AURA web app<br/>New investigation · Agents · History"]
  end

  subgraph APP["AURA server (Next.js)"]
    API["API<br/>wallet sign-in · requests · approvals"]
    WF["Background workflows<br/>investigate · approve · score later"]
    POL["Rulebook (deterministic policy)<br/>LOW RISK / REVIEW / REJECT"]
    GUARD["Transaction guard<br/>limits · fresh quote · allowed router · kill switch"]
  end

  subgraph AGENTS["Six AI agents (LangGraph)"]
    direction LR
    SPEC["Market · Security · Liquidity<br/>run in parallel"]
    CHAL["Red-team → Simulation → Decision"]
    SPEC --> CHAL
  end

  DB[("MongoDB<br/>requests · reports · forecasts · history")]

  subgraph DATA["Live data sources"]
    PRICES["SaucerSwap Testnet prices<br/>Hedera mirror node · Etherscan"]
  end

  subgraph CHAIN["Public testnet records"]
    ENS["ENS on Sepolia<br/>agent names + signing keys"]
    HCS["Hedera Consensus Service<br/>forecasts · decisions"]
    SAU["SaucerSwap<br/>Hedera swap by AURA's agent account"]
    UNI["Uniswap<br/>Sepolia swap signed by the user"]
  end

  MM -- "sign in / sign swap" --> UI
  UI --> API
  API --> DB
  API --> WF
  WF --> AGENTS
  AGENTS -- "read live data" --> PRICES
  AGENTS -- "verify identity, sign reports" --> ENS
  AGENTS -- "commit forecast first" --> HCS
  AGENTS --> POL
  POL -- "result + reasons" --> UI
  UI -- "user approves" --> API
  API -- "record decision" --> HCS
  API --> GUARD
  GUARD -- "Hedera lane" --> SAU
  GUARD -- "Sepolia lane: prepared tx" --> MM
  MM --> UNI
  WF -- "after the window: reveal + Brier score" --> HCS
  WF --> DB
  DB -- "track record" --> UI
```

**In short:**
- **Front end:** the web app plus MetaMask. Your wallet proves who you are, and on Sepolia it signs the swap.
- **Server:** checks your sign-in, saves each request and runs the slow steps (investigating, approving, scoring) as background workflows that survive restarts.
- **Agents:** read live market data, sign their reports with their ENS identities, and lock the forecast on Hedera before any decision.
- **Rulebook and guard:** fixed code, not AI, decides the risk level and checks every swap against the approved plan before anything is sent.
- **Public records:** ENS proves who each agent is, HCS proves what was predicted and decided and when, and the swap receipt proves what actually happened.
- **Scoring loop:** once the forecast window closes, a workflow compares the forecast with the real price and updates the agent's public track record.

## Safety rules

- **No trade without you.** The policy never approves on its own; a person must approve.
- **Checks before every swap:** valid signed reports from verified identities, a forecast proof on HCS, a recorded decision, a fresh quote, the allowed router and tokens, slippage and amount limits, and a kill switch.
- **Receipts are verified.** A swap counts only if what was received matches what was planned, not just "transaction succeeded".
- **No fake data.** If a provider is down, the app says *unavailable*; it never fills in made-up numbers.
- **Execution is off by default.** Swaps need explicit settings to be turned on (see below).

## Check it yourself (public testnet records)

- HCS topic for forecasts and decisions: [`0.0.11750180`](https://hashscan.io/testnet/topic/0.0.11750180)
- AURA agent account (Hedera swaps): [`0.0.11755482`](https://hashscan.io/testnet/account/0.0.11755482)
- Agent identities: `*.wendy123.eth` on ENS Sepolia

---

## Running it locally

**You need:** Node.js 22 (see `.nvmrc`), npm, the MetaMask browser extension and a MongoDB database.

```bash
nvm use
npm ci
cp .env.example .env.local   # then fill in the values (never commit this file)
npm run dev
```

Open http://localhost:3000.

### Settings in `.env.local`

| Group | Settings | Needed for |
|---|---|---|
| Login and storage | `MONGODB_URI`, `AUTH_SECRET` (32+ random characters), `APP_ORIGIN=http://localhost:3000` | Signing in and saving runs |
| Agent identities | `SEPOLIA_RPC_URL`, `ENS_PARENT_NAME`, `ENS_AGENT_KEYS_JSON` | Signed agent reports |
| Hedera | `HEDERA_ACCOUNT_ID`, `HEDERA_PRIVATE_KEY`, `HEDERA_TOPIC_ID`, `HEDERA_AGENT_ACCOUNT_ID`, `HEDERA_AGENT_PRIVATE_KEY` | HCS records and the Hedera swap |
| Uniswap | `UNISWAP_API_KEY` | Sepolia quotes |
| Optional | `OPENAI_API_KEY` | Extra AI summary only |

Keep all keys private. Use testnet accounts only.

**Turning on swaps (demo only):** set `ENABLE_TESTNET_EXECUTION=true` and `ENABLE_AUTONOMOUS_EXECUTION=true`, then restart. For a quick score during a demo, set `PREDICTION_WINDOW_SECONDS=600` (the score then appears about 20 minutes after the run). Set the flags back to `false` afterwards.

> `ENABLE_DEMO_REVIEW_OVERRIDE=true` lets the owner approve a **REVIEW** result on testnet so the full flow can be shown. It never overrides REJECT or any safety check, and the HCS record clearly marks it as a demo override. Keep it off outside demos.

### Demo flow

1. **Agents** page: six live ENS identities and their track records.
2. New investigation: Hedera Testnet, **1 HBAR → SAUCE, 1% slippage**.
3. Watch the agents work (about 20 s), with the forecast committed on HCS and the policy result and its reasons.
4. Click **Approve & swap** before the quote countdown runs out. You get the HCS decision record and a verified SaucerSwap receipt.
5. About 20 minutes later, the forecast's Brier score appears on the run and on the **Agents** page.

The full runbook is in [docs/demo-full-flow.md](docs/demo-full-flow.md).

## Tech stack

Next.js (TypeScript) · LangGraph.js · MongoDB · Vercel Workflow · wagmi/viem with MetaMask · ENS on Sepolia · Hedera Consensus Service · SaucerSwap · Uniswap.

## Project layout

```
src/app/          pages and API routes
src/components/   user interface
src/modules/ai/   agents, policy, forecasting and scoring
src/modules/ens/  agent identities and signature checks
src/modules/web3/ HCS records, quotes, guarded swaps and receipts
src/workflows/    long-running steps (investigation, approval, scoring)
tests/            automated tests (test-only fixtures live here)
```

## Checks

```bash
npm run check   # lint, type check, tests and production build
```

The tests need no private keys and never send real transactions.

## Licence

Started from the official Scaffold HBAR template (`hedera-dev/scaffold-hbar`). Upstream MIT notices remain in [LICENCE](LICENCE).
