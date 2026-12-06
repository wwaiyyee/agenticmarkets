# AURA - Pending Work Analysis

**Generated:** 2026-12-06  
**Current Branch:** `wy` (Person 1 - WY)  
**Last Commits:** 8 commits ready to push  
**Status:** Investigation workflow complete, execution integration pending

---

## 🎯 Current State Summary

### ✅ What's Complete (Person 1 - WY Scope)

**Investigation Workflow (100%)**
- Complete user submission → 6 agents → review → approval → HCS recording flow
- State machine: CREATED → INVESTIGATING → COMPLETED
- MongoDB persistence with owner isolation
- 3 API endpoints: submit, status, approve
- `/workflow` page with real-time progress (2s polling)
- Policy decision transformation (AI format → shared schema)
- HCS `recordDecision()` integration (type-safe, working)
- 1,600+ lines of new code committed

**Files Delivered:**
- `src/lib/investigation-store.ts` - Investigation lifecycle
- `src/lib/run-investigation.ts` - LangGraph agent execution
- `src/lib/policy-transform.ts` - Policy format transformation
- `src/app/api/investigations/submit/route.ts` - Submit endpoint
- `src/app/api/investigations/[id]/status/route.ts` - Status polling
- `src/app/api/investigations/[id]/approve/route.ts` - Approval + HCS
- `src/app/workflow/page.tsx` - Complete UI (324 lines)
- `docs/WORKFLOW-COMPLETE.md` - Architecture documentation
- `docs/INTEGRATION-STATUS.md` - Current progress
- `docs/MILESTONE-COMPLETE.md` - What's been built

**Foundation (BASE-01, BASE-02)**
- RainbowKit wallet integration (MetaMask, Rainbow, WalletConnect)
- Hedera Testnet (296) + Sepolia (11155111) support
- Secure signed login (nonce/verify/logout)
- MongoDB connection + collections
- Service registry pattern
- Shared schemas/types (Zod validation)
- CI with frozen-file check

**AI Module (AI-01 to AI-04)**
- LangGraph StateGraph with 6 agents
- Parallel execution (Market/Security/Liquidity)
- Sequential flow (Red Team → Simulation → Decision)
- Deterministic policy evaluation
- Risk scoring (weighted: 20% market, 35% security, 20% liquidity, 15% red team, 10% simulation)
- Bounded timeouts, explicit reducers
- Structured evidence validation

---

## 🚧 What's Pending - Organized by Priority

### **Priority 1: Execution Integration** (WEB-03 to WEB-06)

**Owner:** Person 3 (FY - confirmed as Web3 owner per handover)  
**Status:** Partially complete, needs integration wiring  
**Blocker:** Execution guards not wired to approval flow

#### WEB-03: Uniswap Sepolia User-Signed Swap
- **Status:** TODO per FEEDBACK.md
- **What exists:** 
  - Uniswap quote provider (live testnet verified)
  - Quote validation and storage
  - Guard validation logic (checks quote, intent, audit)
- **What's missing:**
  - `prepareUserSwap()` integration with approval
  - Build unsigned transactions (approval/permit/swap)
  - Validate calldata against stored intent
  - Return unsigned txs to frontend
  - User signature flow in UI
  - Receipt verification after user submits

**Estimated Time:** 3-4 hours

#### WEB-04: SaucerSwap Hedera Agent-Autonomous Swap
- **Status:** IN_PROGRESS per FEEDBACK.md
- **What exists:**
  - SaucerSwap quote working (1 HBAR → 55689035 raw SAUCE)
  - Testnet V1 contracts verified
  - Agent guard validation complete
- **What's missing:**
  - Separate funded trading signer setup
  - Budget reservation (atomic, per-swap caps)
  - Actual swap submission with agent signer
  - Receipt verification
  - Reconciliation for uncertain outcomes
  - Daily limits enforcement

**Estimated Time:** 4-5 hours

#### WEB-05: Guard, Receipt, Reconciliation
- **Status:** IN_PROGRESS per FEEDBACK.md
- **What exists:**
  - Autonomous-lane intent guard (`bac11a6`)
  - Guard validates: audit proof, quote freshness, actor, tokens, amounts
- **What's missing:**
  - User-lane guard (session wallet = actor check)
  - Atomic budget reservation before swap
  - Receipt verification (decode transaction, validate events)
  - Reconciliation (handle UNKNOWN → reconcile with mirror)
  - Idempotency (prevent duplicate swaps for same intent)

**Estimated Time:** 3-4 hours

#### WEB-06: Quote/Execution/Audit API + UI Integration
- **Status:** TODO per FEEDBACK.md
- **What's missing:**
  - Quote preview endpoint (POST /api/quotes)
  - Execution endpoints (prepare, confirm)
  - Audit export endpoint (GET /api/audit/[id])
  - Execution panel in `/workflow` page
  - Transaction explorer links (Etherscan/HashScan)
  - HCS topic/sequence display
  - Execution receipt display

**Estimated Time:** 3-4 hours

**Total WEB-03 to WEB-06:** ~13-17 hours

---

### **Priority 2: ENS Identity & Agent Discovery** (ENS-01 to ENS-06)

**Owner:** Person 2 (Wendy - confirmed as ENS owner per AGENTS.md)  
**Status:** Mostly TODO, service implementation done per handover  
**Note:** Per `web3-handover.md`, ENS service is "fully done" - need to verify and integrate

#### Current ENS State (from web3-handover.md)
- ✅ ENS service implementation complete
- ✅ Six agent names configured
- ✅ EIP-712 signing working
- ✅ Identity resolution working
- ⏳ Frontend integration pending
- ⏳ Historical verification pending

#### What's Needed:

**ENS-01 & ENS-02: Parent + Six Subnames** (may be done)
- Verify parent name registered
- Verify six subnames exist: market, security, liquidity, redteam, simulation, decision
- Verify signing addresses configured
- **Check:** `src/modules/ens/service.ts` - review actual state

**ENS-03: Records/Metadata** (may be done)
- Verify text records: `aura.role`, `aura.capabilities`, `aura.version`
- Verify resolver configuration
- **Check:** Call `discoverAgents()` to see actual data

**ENS-04: Permission Isolation** (needs testing)
- Verify scoped permissions (agent can only update own capabilities)
- Negative tests: cross-agent update fails, role change fails
- **Missing:** Test suite for permission boundaries

**ENS-05: Service Integration** (may be done)
- EIP-712 signing ✅ (per handover)
- Historical resolution ⏳ (needs verification)
- **Check:** `verifySignature()` and `resolveAgentAt()` working?

**ENS-06: Agents Page + Discovery Route** (needs implementation)
- **Missing:** `/agents` page shows real ENS data (currently shows placeholders)
- **Missing:** `GET /api/agents` endpoint
- **Missing:** Reputation integration (P1 joins Brier scores)

**Estimated Time:** 2-4 hours (if service is truly done, just integration)

---

### **Priority 3: Prediction & Evaluation Workflow** (AI-05, AI-06)

**Owner:** Person 1 (WY)  
**Status:** TODO per FEEDBACK.md  
**Dependencies:** WEB-02 (commit/reveal), ENS-05 (signing), execution integration

#### AI-05: Durable Investigation + Evaluation Workflow
- **What's done:**
  - Investigation workflow complete (submit → agents → approve)
  - LangGraph execution working
  - MongoDB persistence
- **What's missing:**
  - Vercel Workflow integration (durable execution)
  - Prediction commitment step (call `commitPrediction()`)
  - Scheduled evaluation workflow (wait for deadline)
  - Due scheduler (scan committed predictions)
  - Recovery from crash/restart

**Files to create:**
- `src/workflows/investigation.ts` - Vercel Workflow steps
- `src/workflows/evaluate-prediction.ts` - Evaluation workflow
- Durable sleep, side effects in steps
- Workflow registration

**Estimated Time:** 4-6 hours

#### AI-06: Evaluation, Scoring, Reputation
- **What's done:**
  - Brier score calculation (`src/modules/ai/evaluation/brier-score.ts`)
  - Evaluation schema defined
- **What's missing:**
  - Outcome observation (fetch price at deadline)
  - Historical ENS verification (resolve agent at commit block)
  - Reveal verification (check hash, signature, timing)
  - Score calculation integration
  - Aggregate reputation by agent
  - Persist evaluations to MongoDB
  - HCS `recordEvaluation()` call
  - Coverage tracking (committed vs evaluated)

**Files to create:**
- `src/modules/ai/evaluation/outcome-observation.ts`
- `src/modules/ai/evaluation/evaluation-engine.ts`
- `src/lib/reputation-store.ts`

**Estimated Time:** 4-6 hours

**Total AI-05 & AI-06:** ~8-12 hours

---

### **Priority 4: Integration Milestones** (INT-01, INT-02)

**Owner:** All (WY leads)  
**Dependencies:** All above components

#### INT-01: First Real Integrated Investigation
- Submit investigation
- 6 agents work (Market → Security → Liquidity → Red Team → Simulation → Decision)
- ENS signs Liquidity report
- HCS records prediction commitment
- Schedule evaluation for future
- **Status:** Partially done (investigation works, missing commit/schedule)

#### INT-02: Both Live Swap Lanes + Completed Evaluation
- Approve investigation
- HCS records decision
- Execute Uniswap swap (user-signed)
- Execute SaucerSwap swap (agent-autonomous)
- Handle rejection path
- Wait for outcome deadline
- Evaluate prediction
- Show Brier score
- **Status:** Missing execution + evaluation

**Estimated Time:** 4-6 hours (testing, debugging, integration)

---

### **Priority 5: Final Release** (AI-07, REL-01)

#### AI-07: Integration, Deploy, CI
- Vercel deployment
- Environment variables configured
- CI passing with real tests
- **Estimated Time:** 2-3 hours

#### REL-01: Regression, Live Proof, Demo
- End-to-end regression test
- Live proof collection
- Demo video/screenshots
- Final sign-off
- **Estimated Time:** 3-4 hours

---

## 📊 Time Estimates Summary

| Component | Priority | Estimated Hours |
|-----------|----------|----------------|
| **WEB-03 to WEB-06** (Execution) | P1 | 13-17 hours |
| **ENS-01 to ENS-06** (Identity) | P2 | 2-4 hours |
| **AI-05 & AI-06** (Prediction/Eval) | P3 | 8-12 hours |
| **INT-01 & INT-02** (Integration) | P4 | 4-6 hours |
| **AI-07 & REL-01** (Release) | P5 | 5-7 hours |
| **Total** | | **32-46 hours** |

**With 3 developers working in parallel:** ~15-20 hours wall-clock time

---

## 🔥 Critical Path Analysis

### Must Complete for MVP (Blocking)

1. **WEB-03/04/05** - Execution guards + both swap lanes (Person 3)
   - Blocks: Real swaps, transaction receipts, demo
   
2. **ENS-06** - Agents page integration (Person 2)
   - Blocks: Agent discovery UI, identity display
   
3. **AI-05** - Workflow + prediction commitment (Person 1)
   - Blocks: Scheduled evaluation, durability

4. **AI-06** - Evaluation + scoring (Person 1)
   - Blocks: Reputation display, accountability proof

5. **INT-01/02** - End-to-end integration (All)
   - Blocks: Release

### Nice to Have (Optional)

- **WEB-07** - Revenue/cost payments (P1 priority, only if competition requires)
- Quote storage with investigation (can hardcode for demo)
- Advanced simulation scenarios
- UI polish, charts, mobile optimization

---

## 🎯 Recommended Next Steps

### Immediate (Today)
1. **Push commits** to `origin/wy`
2. **Verify ENS state** - Check if `src/modules/ens/service.ts` is truly done
3. **Plan execution integration** - Person 3 starts WEB-03 (Uniswap)

### Short-term (Tomorrow)
1. **Complete execution** - WEB-03/04/05/06 (Person 3 leads)
2. **Wire agents page** - ENS-06 integration (Person 2)
3. **Start workflow** - AI-05 Vercel Workflow (Person 1)

### Medium-term (Day 2-3)
1. **Evaluation workflow** - AI-06 scoring + reputation
2. **Integration testing** - INT-01/02 end-to-end
3. **Deploy + regression** - AI-07, REL-01

---

## 📋 Per-Person Checklist

### Person 1 (WY) - AI & Integration
- [ ] Push 8 commits to `origin/wy`
- [ ] AI-05: Implement Vercel Workflow for investigation
- [ ] AI-05: Add prediction commitment step
- [ ] AI-05: Create evaluation scheduler
- [ ] AI-06: Implement outcome observation
- [ ] AI-06: Wire historical ENS verification
- [ ] AI-06: Build reputation aggregation
- [ ] AI-07: Vercel deployment
- [ ] INT-01/02: Integration testing
- [ ] REL-01: Final demo

### Person 2 (Wendy) - ENS
- [ ] ENS-01/02: Verify parent + six subnames exist
- [ ] ENS-03: Verify text records configured
- [ ] ENS-04: Test permission isolation (negative tests)
- [ ] ENS-05: Verify historical resolution works
- [ ] ENS-06: Implement `/agents` page
- [ ] ENS-06: Create `GET /api/agents` endpoint
- [ ] Integration: Join reputation scores from P1

### Person 3 (FY) - Web3 & Execution
- [ ] WEB-03: Wire `prepareUserSwap()` to approval
- [ ] WEB-03: Build unsigned transaction sequence
- [ ] WEB-03: Add user signature UI flow
- [ ] WEB-03: Receipt verification
- [ ] WEB-04: Setup funded trading signer
- [ ] WEB-04: Implement `executeAgentSwap()`
- [ ] WEB-04: Budget reservation + limits
- [ ] WEB-05: User-lane guard
- [ ] WEB-05: Reconciliation logic
- [ ] WEB-06: Quote/execution/audit APIs
- [ ] WEB-06: Execution UI in `/workflow`
- [ ] WEB-06: Explorer links + receipt display

---

## 🚨 Known Blockers

### Infrastructure
- ✅ **RESOLVED:** MongoDB connection (needs `.env` credentials)
- ✅ **RESOLVED:** OpenAI API key configured
- ⏳ **PENDING:** Vercel Workflow credentials
- ⏳ **PENDING:** Live price source configuration (F-05)

### Technical
- ⏳ **Policy format transformation** - ✅ DONE in latest commits
- ⏳ **HCS integration** - ✅ DONE, type-safe
- ⏳ **Execution guards** - Partially done, needs wiring
- ⏳ **Durable workflows** - Not yet implemented

### Cross-Team
- ⏳ **BASE-02 approval** - Shared schemas need P2/P3 sign-off
- ⏳ **ENS verification** - Need to confirm "fully done" claim
- ⏳ **Handover sync** - Person 3 needs to review web3-handover.md

---

## 📝 Notes

1. **Investigation workflow is production-ready** - Can demo submit → agents → review → approval flow today
2. **Execution integration is the critical path** - WEB-03 to WEB-06 blocks MVP
3. **ENS may be mostly done** - Need verification, possibly just integration work
4. **Prediction/evaluation is independent** - Can develop in parallel with execution
5. **32-46 hours remaining** - With 3 people, 15-20 hours wall-clock if well-coordinated

---

## 🎬 Demo Readiness

### Can Demo Now
- ✅ Wallet connection (RainbowKit, MetaMask, Hedera Testnet)
- ✅ Investigation submission (token, address, chain)
- ✅ 6 AI agents working (real-time progress)
- ✅ Agent reports display (risk scores, evidence)
- ✅ Policy decision (REVIEW/REJECT with reasons)
- ✅ Approval flow (consent checkboxes)
- ✅ HCS recording (graceful if not configured)

### Cannot Demo Yet
- ❌ Quote preview
- ❌ Swap execution (Uniswap or SaucerSwap)
- ❌ Transaction receipts
- ❌ Agent identity display (ENS names/roles)
- ❌ Prediction commitment
- ❌ Evaluation/scoring
- ❌ Reputation/Brier scores
- ❌ Full end-to-end workflow

---

**MVP Completion:** ~75% (investigation workflow done, execution pending)  
**Critical Path:** Execution integration (WEB-03 to WEB-06)  
**Estimated Completion:** 15-20 hours with 3-person parallel work
