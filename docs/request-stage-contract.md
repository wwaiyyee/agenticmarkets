# Request stage display: frontend ↔ backend contract

Audience: WY (UI and AI owner), FY (Web3) and Wendy (ENS), when changing a backend stage or restyling the tracker.

The **Request status** section (`src/components/RequestStageTracker.tsx`) shows how far one saved trade investigation got. It is deliberately plain so the UI owner can restyle it. Its logic is a single pure function, `deriveRequestStages()` in `src/lib/request-stages.ts`, which reads only what the backend already returns.

## Data path

1. The browser polls `GET /api/investigations/[id]` (`TradeAnalysisStatusSchema`) every 2 s while `status === "RUNNING"` or the approval continuation is `QUEUED`/`RUNNING`.
2. The tracker reads `progress`, `review`, `continuation`, `status` and `error` from that response.
3. Rows come from `FLOW_STAGES` in `src/lib/investigation-progress.ts`, which is the backend's own list. Adding, renaming or reordering a stage there changes the display automatically. Every writer is typed as `FlowStage`, so a stage that is not in the list does not compile.

## Status words

The backend's `StageProgress.status` values are used unchanged: `RUNNING`, `SUCCEEDED`, `PARTIAL`, `FAILED`, `WAITING`, `NOT_REQUESTED`. The frontend adds one value, `NOT_STARTED`, for a stage with no saved entry. Each row exposes `data-stage`, `data-status` and `data-source` (`progress`, `review`, `continuation` or `none`) for styling and tests.

**Current stage:** the first `RUNNING` stage, otherwise the first `FAILED`, otherwise the first `WAITING`.

**Fallbacks:** used only when a stage has no `progress` entry. A saved `progress` entry always takes precedence.

- `review`: comes from the stored `review` (approved or declined). If the analysis is completed and has no review, it shows `WAITING`.
- `execution`: comes from `continuation.status`:

  | `continuation.status` | Shown as |
  |---|---|
  | `QUEUED`, `RUNNING` | `RUNNING` |
  | `PREPARED` | `WAITING` (sign in MetaMask) |
  | `CONFIRMED` | `SUCCEEDED` |
  | `FAILED` | `FAILED` |
  | `UNKNOWN`, `INELIGIBLE` | `WAITING`, with the first stored reason |
  | `DECLINED`, `REVIEWED` | `NOT_REQUESTED` |

## Who writes each stage

| Stage | Backend writer | Notes |
|---|---|---|
| `discovery`, `quote`, `sources` | `src/lib/trade-analysis.ts` | — |
| `market`, `security`, `liquidity`, `merge`, `sign`, `human_review`, `commitment`, `redteam`, `simulation`, `decision`, `policy` | `src/modules/ai/agents/investigation-graph.ts` | `commitment` detail now comes from `src/lib/forecast-commitment.ts`. |
| `review` | `src/lib/trade-analysis-store.ts` (WAITING on completion), `src/lib/investigation-review.ts` (SUCCEEDED on review) | — |
| `audit` | `src/modules/ai/agents/approval-graph.ts` | — |
| `execution` | `approval-graph.ts`, `src/lib/user-swap-verification.ts` (MetaMask verify) | — |
| `evaluation` | `src/lib/forecast-commitment.ts` (WAITING once evaluation is scheduled), `recordBlockedEvaluation` in `src/workflows/steps/schedule-evaluation.ts` (WAITING with the reason when a due evaluation cannot be scored) | No forecast commitment yet means `NOT_STARTED`. A score is never written while the price source is unapproved. |

## Rules for backend changes

- Write progress only through the typed `ProgressReporter` or `store.progress`, using a `FlowStage` id and a short, user-safe `detail` (at most 600 characters). Never put secrets, salts or private forecast contents in it.
- Never send a status the backend has not observed. Leave the stage empty instead, so the display shows `NOT_STARTED`.
- If you add a stage, add it to `FLOW_STAGES` and extend `tests/request-stages.test.tsx` when it needs a fallback.

## Not covered

The legacy `/?id=<uuid>` view (from `/api/investigations/submit`) uses a different record shape and is not shown by this tracker.
