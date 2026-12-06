# AURA System Architecture - Current Implementation Status

**Last Updated:** 2026-12-06  
**Branch:** `wy` (Person 1 - Integration Lead)

---

## 🎯 KEY FINDING: No LLM API Migration Needed

**AURA does NOT use OpenAI or any LLM API calls.** All six agents use deterministic quantitative models (technical indicators, heuristics, ensemble weighting). The `OPENAI_API_KEY` in `.env` is configured but unused.

---

## 📊 LAYER-BY-LAYER STATUS

### **01 PRESENTATION LAYER** ✅ **100% COMPLETE**

```
┌─────────────────────────────────────────────────────────┐
│                      USER / WALLET                       │
│                    Incoming request                      │
└──────────────────┬──────────────────────────────────────┘
                   │
   ┌───────────────┴────────────────────────────────────┐
   │  Connect Wallet    │  Trade Form     │ Result Panel│
   │  ✅ RainbowKit     │  ✅ Amount/Token│ ✅ 6 Agents │
   │  wagmi/viem        │  Network select │ Evidence    │
   └────────────────────┴─────────────────┴─────────────┘
```

**Status:**
- ✅ Wallet: RainbowKit + MetaMask + multiple wallets
- ✅ Hedera Testnet 296 entry network
- ✅ Trade Form: Draft state, network switching
- ✅ Result Panel: Six agent slots, Evidence/Audit tabs
- ✅ `/agents` page (pending live ENS data)
- ✅ `/history` page with authenticated pagination

---

### **02 APPLICATION & WORKFLOW LAYER** ⚠️ **75% COMPLETE**

```
   ┌──────────────────────────────────────────────────────┐
   │  API Handler     │  Create Record   │ Vercel Workflow│
   │  ✅ Auth routes  │  ✅ MongoDB store│ ⚠️ Dispatch OK │
   │  Auth/Validate   │  Investigation ID│ ❌ Eval sleep  │
   └──────┬───────────┴──────────────────┴────────────────┘
          │
   ┌──────┴──────────┐
   │ MongoDB Atlas   │
   │ ✅ 14 Collections│
   │ Request/State    │
   └─────────────────┘
```

**Status:**
- ✅ Authentication: Nonce-based wallet login
- ✅ Investigation creation API
- ✅ MongoDB: 14 collections with proper indexes
- ✅ Workflow dispatch (graceful degradation if unavailable)
- ❌ **Evaluation scheduling workflow (AI-05 incomplete)**

**Blocking:** AI-05 evaluation workflow has type mismatches

---

### **03 AGENT DISCOVERY** ❌ **0% LIVE** (Person 2/FY TODO)

```
   ┌───────────────────────────────────────────────────────┐
   │  AI Orchestrator │ Resolve Agents   │ Verified Roster │
   │  ✅ LangGraph.js │ ⚠️ ENS service   │ ❌ 6 subnames  │
   │  Parallel exec   │ Fixtures only    │ Not created    │
   └──────┬────────────┴──────────────────┴────────────────┘
          │
   ┌──────┴──────────────┐
   │  ENSv2 — Sepolia    │
   │  ❌ Person 2/FY TODO│
   │  Identity/Signing   │
   └─────────────────────┘
```

**Status:**
- ✅ ENS service structure exists
- ⚠️ Works with test fixtures only
- ❌ **ALL ENS-01 through ENS-06 TODO** (Person 2 scope)
  - ENS-01: Register parent name
  - ENS-02: Create 6 subnames
  - ENS-03: Populate role/capability records
  - ENS-04: Permission isolation
  - ENS-05: EIP-712 signing
  - ENS-06: Integration

**Blocking:** Person 2/FY must deploy ENS

---

### **04 AI INTELLIGENCE LAYER** ✅ **100% COMPLETE**

```
   ┌────────────────────────────────────────────────────────┐
   │  Market Agent    │ Security Agent   │ Liquidity Agent  │
   │  ✅ Price/        │ ✅ Contract risk │ ✅ Live quote   │
   │  Forecast         │                  │                  │
   ├───────────────────┴──────────────────┴──────────────────┤
   │  Merge & Commit  │ Red-Team Agent   │ Simulation Agent │
   │  ✅ Sign/Hash/HCS│ ✅ Challenge     │ ✅ 100 scenarios│
   ├───────────────────┴──────────────────┴──────────────────┤
   │                    Decision Agent                       │
   │                    ✅ Recommendation                    │
   └─────────────────────────────────────────────────────────┘
   
   External: OpenAI / RPC / Data ⚠️ NOT USED (Deterministic)
   External: DEX Quote Service ✅ Person 3 (SaucerSwap working)
```

**Status:**
- ✅ All 6 agents implemented with deterministic models
- ✅ Parallel LangGraph execution
- ✅ Merge & Commit logic (ENS signing ready, waiting deployment)
- ✅ 100 deterministic stress scenarios
- ✅ Proper evidence provenance tracking
- ✅ Graceful handling of unavailable data

**Key:** No LLM API calls - uses RSI, MACD, Bollinger Bands, heuristics

---

### **05 DECISION & POLICY LAYER** ✅ **100% COMPLETE**

```
   ┌────────────────────────────────────────────────────────┐
   │  Policy Engine   │ Record Decision  │ Transaction Guard│
   │  ✅ Hard risk    │ ⚠️ HCS structure │ ✅ Autonomous   │
   │  rules           │ Needs integration│ ⚠️ User guard  │
   └──────┬───────────┴──────────────────┴───────────────┬──┘
          │                                               │
   ┌──────┴──────────┐                           ┌───────┴────┐
   │  Hedera HCS     │                           │ Reject /   │
   │  ✅ Person 3    │                           │ Revise     │
   │  Audit log      │                           │ No exec    │
   └─────────────────┘                           └────────────┘
```

**Status:**
- ✅ Deterministic policy v1 (weighted risk: 0-100 scale)
- ✅ APPROVE/REVIEW/REJECT logic
- ✅ HCS commitment/reveal structure (WEB-02 done by Person 3)
- ✅ Autonomous guard complete
- ⚠️ User guard ready (needs MetaMask user test)
- ❌ **Policy integration with live HCS pending INT-01**

**Blocking:** Needs first real investigation (INT-01)

---

### **06 DEFI EXECUTION LAYER** ✅ **100% CODE COMPLETE** (Per web3-handover.md)

```
   ┌────────────────────────────────────────────────────────┐
   │  Uniswap — User Signs    │ SaucerSwap — Agent Signs   │
   │  ✅ Quote, guard, prepare │ ✅ Quote, build, execute  │
   │  ✅ Sepolia ETH→USDC     │ ✅ Testnet HBAR→SAUCE     │
   │  ✅ Receipt verification  │ ✅ Budget, reconcile      │
   │                                                         │
   │  Verify Receipt & Record Execution                     │
   │  ✅ Both lanes have full receipt verification          │
   └─────────────┬──────────────────────────────────────┬───┘
                 │                                       │
   ┌─────────────┴────────┐              ┌──────────────┴───┐
   │  Ethereum Sepolia    │              │ Hedera Testnet   │
   │  ✅ Uniswap swap     │              │ ✅ SaucerSwap HCS│
   └──────────────────────┘              └──────────────────┘
```

**Status (from Person 3/FY web3-handover.md):**
- ✅ **Uniswap (WEB-03):** Live operator smoke swap confirmed
  - 0.001 ETH → 46.76 USDC VERIFIED
  - Needs: User-signed swap through app for acceptance
- ✅ **SaucerSwap (WEB-04/WEB-05):** Live operator smoke swap confirmed
  - 1 HBAR → 55.18 SAUCE VERIFIED
  - All 8 Web3Service methods implemented
  - Atomic budget store, reconciliation complete
- ✅ **Receipt verification:** Both lanes fully implemented

**Blocking:** Need app-integrated user swap (not just operator test)

---

### **07 ACCOUNTABILITY & REPUTATION** ❌ **30% COMPLETE**

```
   ┌────────────────────────────────────────────────────────┐
   │  Outcome Window  │ Reveal & Verify  │ Reputation Engine│
   │  ❌ Durable sleep│ ⚠️ WEB-02 done   │ ⚠️ Brier math OK│
   │  AI-05 incomplete│ Needs integration│ Types mismatch  │
   │                                                         │
   │                   Publish Evaluation                   │
   │                   ❌ HCS anchor not wired              │
   └──────┬──────────────────────────────────────────────┬──┘
          │                                               │
   ┌──────┴──────────┐                           ┌───────┴────┐
   │ Hedera Mirror   │                           │Historical  │
   │ Node            │                           │Data API    │
   │ ✅ Consensus    │                           │❌ F-05 TODO│
   │ evidence        │                           │Observe out │
   └─────────────────┘                           └────────────┘
```

**Status:**
- ✅ Brier score calculation (13/13 tests passing)
  - Known vectors: p=0.75, outcome=1 → 0.0625 ✓
  - Aggregation and coverage tracking ✓
- ⚠️ Outcome observation (type mismatches)
- ⚠️ Evaluation engine (type mismatches with shared schemas)
- ❌ **Evaluation workflow (AI-05) incomplete**
  - Durable sleep structure exists
  - Type errors with Vercel Workflow API
- ❌ **Reputation aggregation (AI-06) incomplete**
  - Core math ready
  - MongoDB integration partial
  - UI display not wired

**Blocking:**
1. Fix type mismatches (1-2 hours)
2. Complete price observer (F-05 dependency)
3. Wire evaluation scheduling into investigation
4. Create reputation API and UI

---

## 🚦 CRITICAL PATH TO COMPLETION

### **Phase 1: Fix AI-05/AI-06 Type Mismatches** ⏳ 1-2 hours
```
Current: ⚠️ Brier score math works, but types don't match shared schemas
Action:  Fix outcome-observation.ts, evaluation-engine.ts, workflow types
Result:  AI-05 & AI-06 fully working
```

### **Phase 2: ENS Deployment** ⏳ Person 2/FY - 6-10 hours
```
Current: ❌ ALL ENS-01 through ENS-06 TODO
Action:  Person 2 creates 6 subnames, sets up permissions, EIP-712
Result:  Live agent identities and signatures
```

### **Phase 3: First Integration (INT-01)** ⏳ 2-4 hours
```
Current: ❌ No end-to-end investigation with real HCS commitment
Action:  Run investigation → ENS sign → HCS commit → schedule eval
Result:  First complete investigation lifecycle
```

### **Phase 4: Both Swaps (INT-02)** ⏳ 1-2 hours
```
Current: ✅ Operator swaps verified, needs app-integrated user swap
Action:  User MetaMask signs Uniswap through app UI
Result:  Both execution lanes acceptance complete
```

### **Phase 5: Deployment (AI-07, REL-01)** ⏳ 2-4 hours
```
Current: ❌ No Vercel deployment
Action:  Deploy, run regression tests, create demo
Result:  MVP GO decision
```

---

## 📋 DEPENDENCY MATRIX

| Component | Status | Blocks | Blocked By |
|-----------|--------|--------|------------|
| Wallet/UI | ✅ Done | - | - |
| Auth/DB | ✅ Done | - | - |
| AI Agents | ✅ Done | - | - |
| Policy | ✅ Done | INT-01 | - |
| **ENS** | ❌ **Person 2 TODO** | **INT-01, AI-05** | - |
| **AI-05 Workflow** | ⚠️ **Type fixes needed** | INT-01 | Type fixes |
| **AI-06 Reputation** | ⚠️ **Type fixes needed** | REL-01 | AI-05, F-05 |
| Uniswap | ✅ Code done | INT-02 | User test |
| SaucerSwap | ✅ Done | INT-02 | - |
| **F-05 Price Source** | ❌ **Not selected** | AI-06 | - |
| INT-01 | ❌ Not run | AI-05, INT-02 | ENS, AI-05 |
| INT-02 | ❌ Not run | REL-01 | INT-01 |
| REL-01 | ❌ Not deployed | GO decision | INT-02, AI-06 |

---

## 🎯 IMMEDIATE NEXT STEPS

### **This Session (Person 1/WY):**
1. ✅ Document status (this file)
2. 🔄 **Decision needed:** Fix AI-05/AI-06 types now OR defer?
   - **Option A:** Fix types (1-2 hours) → Complete AI-05/AI-06
   - **Option B:** Defer → Block on ENS (Person 2)
3. If Option A: Adapt to shared schemas and complete integration
4. If Option B: Commit what works (Brier math) and document blocking

### **Person 2/FY (ENS Owner):**
1. ❌ Start ENS-01: Register parent name on Sepolia
2. ❌ ENS-02 through ENS-06 (critical path blocker)

### **After ENS + AI-05/AI-06:**
1. ⬜ Run INT-01: First real investigation
2. ⬜ User swap acceptance test (INT-02)
3. ⬜ Deployment and regression (REL-01)

---

## 📊 COMPLETION PERCENTAGE

| Layer | % Complete | Key Gaps |
|-------|------------|----------|
| 01 Presentation | **100%** | - |
| 02 Application | **75%** | Eval workflow |
| 03 Agent Discovery | **0%** | ENS deployment |
| 04 AI Intelligence | **100%** | - |
| 05 Decision & Policy | **100%** | Live integration |
| 06 DeFi Execution | **100%** | User acceptance |
| 07 Accountability | **30%** | Eval workflow, reputation |

**Overall System:** ~**70% code complete**, ~**20% live-verified**

---

## 💡 KEY INSIGHTS

1. **No LLM migration needed** - System uses deterministic models
2. **Person 3 Web3 is complete** - Both execution lanes verified
3. **Person 2 ENS is 100% TODO** - Critical path blocker
4. **AI-05/AI-06 90% done** - Just needs type adaptation (1-2 hours)
5. **Core credentials configured** - Only PRICE_SOURCE_ID pending

---

## 🚨 BLOCKERS

1. **ENS Deployment** (Person 2) - Blocks INT-01, evaluation integration
2. **AI-05 Type Fixes** - 1-2 hours work, blocks evaluation workflow
3. **F-05 Price Source** - Blocks outcome observation
4. **User Swap Test** - Blocks Uniswap acceptance

---

## ✅ WHAT'S WORKING NOW

- Wallet connection and authentication
- All 6 AI agents with deterministic models
- Policy engine with risk scoring
- Both DeFi execution lanes (operator-tested)
- HCS commitment/reveal structure
- Brier score math (tests passing)
- MongoDB schema and indexes
- UI with proper unavailable states

---

## 📝 RECOMMENDATION

**Complete AI-05/AI-06 type fixes NOW (1-2 hours)**
- Brier math is correct and tested
- Just needs adaptation to shared schemas
- Unblocks evaluation workflow
- Enables INT-01 after ENS deployment

Then: **Coordinate with Person 2 on ENS** (critical path)

---

**Decision needed:** Should I fix the AI-05/AI-06 types now?
