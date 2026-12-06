# AI-05 & AI-06 Implementation Status

## Summary

**AI-05 (Workflow Evaluation Scheduling)** and **AI-06 (Evaluation & Reputation Engine)** implementation started but requires coordination with existing shared types and schemas.

## What Was Implemented (Partially)

### ✅ Core Reputation Logic
1. **Brier Score Calculation** (`src/modules/ai/reputation/brier-score.ts`)
   - Implements formula: `(p/10000 - outcome)²`
   - Known test vectors passing:
     - p=0.75, outcome=1 → score=0.0625
     - p=0.75, outcome=0 → score=0.5625
   - Aggregation with coverage tracking
   - 13/13 tests passing

2. **Outcome Observation** (`src/modules/ai/reputation/outcome-observation.ts`)
   - Price observation at fixed timestamp
   - Binary outcome evaluation (in range = 1, out of range = 0)
   - **Needs adaptation to match `ObservedOutcomeSchema`**

3. **Evaluation Engine** (`src/modules/ai/reputation/evaluation-engine.ts`)
   - Orchestrates: reveal → verify → observe → score → publish
   - Deduplication logic
   - **Has type mismatches with `EvaluationResultSchema`**

### ⚠️ Workflow Integration (Type Errors)
1. **Evaluation Workflow** (`src/workflows/evaluate-prediction.ts`)
   - Durable sleep until observationEnd
   - Step functions for database access
   - **Type errors**: needs adaptation to Vercel Workflow API

2. **Schedule Step** (`src/workflows/steps/schedule-evaluation.ts`)
   - Creates durable schedule in MongoDB
   - Reconciliation for missed schedules
   - **Type errors**: SignedPrediction structure mismatch

### ✅ Database Schema Updates
- Added `evaluationSchedules` collection to `COLLECTIONS`
- Added indexes for evaluations (by agent, by prediction, by status)
- Added index for schedule reconciliation

## Type Mismatches Found

### 1. ObservedOutcome Schema
**Expected** (from `src/shared/schemas.ts`):
```typescript
{
  predictionId: string;
  sourceEvidence: EvidenceRef;
  observedAt: string; // ISO 8601
  observedPrice: string | null; // decimal
  status: "VALID" | "INVALID" | "UNAVAILABLE";
  binaryOutcome: 0 | 1 | null;
  reason?: string;
  provenance: "LIVE" | "TEST_FIXTURE";
}
```

**My Implementation** used:
- `status: "PENDING" | "EVALUATED" | "UNAVAILABLE" | "INVALID"`
- `provenance: "SERVER"` (not in enum)
- Missing `sourceEvidence: EvidenceRef`

### 2. EvaluationResult Schema
**Expected** (from `src/shared/schemas.ts`):
```typescript
{
  evaluationId: string;
  predictionId: string;
  status: "EVALUATED" | "INVALID" | "OUTCOME_UNAVAILABLE" | "EXPIRED_UNREVEALED";
  brierScore: string | null; // decimal string
  identitySnapshot: AgentIdentity;
  evaluatedAt: string; // ISO 8601
  evidenceDigest: string; // sha256 hex
  coverage: EvaluationCoverage;
  provenance: "LIVE" | "TEST_FIXTURE";
}
```

**My Implementation** used:
- `brierScore: number` (should be decimal string)
- Different field names (agentName, agentRole vs identitySnapshot)
- Missing `coverage` field in result
- Extra fields: `correct`, `probability`, `outcome`

### 3. SignedPrediction Structure
**Expected**: Wrapped structure with `.prediction` property
**My Implementation**: Direct access to fields

## What Needs To Be Done

### Immediate Fixes (1-2 hours)
1. ✅ Adapt `outcome-observation.ts` to match `ObservedOutcomeSchema`
2. ✅ Adapt `evaluation-engine.ts` to match `EvaluationResultSchema`
3. ✅ Fix `schedule-evaluation.ts` to handle wrapped SignedPrediction
4. ✅ Fix workflow import/export (Vercel Workflow API)
5. ✅ Convert Brier score from number to decimal string

### Integration Work (2-4 hours)
6. ⬜ Implement price observer adapter (F-05 dependency)
   - Needs `PRICE_SOURCE_ID` configuration
   - Historical price lookup at exact timestamp
7. ⬜ Wire evaluation scheduling into investigation workflow
   - After prediction commitment, schedule evaluation
8. ⬜ Create reconciliation job for missed schedules
9. ⬜ Create reputation aggregation API endpoint
10. ⬜ Update `/agents` page to show Brier scores

### Testing (1-2 hours)
11. ⬜ Unit tests for adapted modules
12. ⬜ Integration test: schedule → sleep → evaluate
13. ⬜ Test deduplication and coverage calculation

## Recommendation

**Option 1: Continue Implementation (Recommended)**
- Fix type mismatches (1-2 hours)
- Complete integration work (2-4 hours)
- **Total:** 3-6 hours to fully working AI-05 & AI-06

**Option 2: Defer to After ENS**
- Block on ENS deployment (Person 2/FY)
- Need real signed predictions for end-to-end test
- Risk: Pushes evaluation to critical path

## Notes

1. **No LLM API needed**: Confirmed that all agents use deterministic models
2. **Price source pending**: F-05 (PRICE_SOURCE_ID) still needs selection
3. **Brier score math validated**: Core algorithm is correct (tests passing)
4. **Database schema ready**: Collections and indexes defined

## Next Steps for Completion

1. Roll back incomplete changes OR fix type mismatches
2. If fixing: Start with outcome-observation.ts adaptation
3. Test each module individually against shared schemas
4. Wire into investigation workflow after WEB-02 commitment
5. Create reputation aggregation service
6. Update UI to display Brier scores on `/agents` page

## Files Changed (Need Review)
- ✅ `src/modules/ai/reputation/brier-score.ts` - Core math correct
- ⚠️ `src/modules/ai/reputation/outcome-observation.ts` - Type mismatches
- ⚠️ `src/modules/ai/reputation/evaluation-engine.ts` - Type mismatches
- ⚠️ `src/workflows/evaluate-prediction.ts` - Workflow API misuse
- ⚠️ `src/workflows/steps/schedule-evaluation.ts` - Type mismatches
- ✅ `src/lib/mongodb.ts` - Collection additions correct
- ✅ `tests/unit/reputation/brier-score.test.ts` - 13/13 passing
- ✅ `docs/implementation-status.md` - Status document
- ✅ `.env` - Gemini API note added (not needed)

## Decision Needed

Should I:
A) **Fix all type mismatches now and complete AI-05/AI-06** (3-6 hours)
B) **Roll back and defer to after ENS deployment** (wait for Person 2)
C) **Keep math modules, discard workflow integration** (partial commit)

My recommendation: **Option A** - The core logic is sound, just needs type adaptation
