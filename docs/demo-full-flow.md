# Full-flow demo runbook (testnet only)

Status: first live run on 2026-12-06 reached REVIEW with the forecast and decision on HCS (details below); live scoring pending. Each live step below needs the owner's explicit go-ahead on the day (HCS messages and swaps are real testnet transactions).

## Current plan: full flow with the testnet demo override (FY, 2026-12-06 evening)

FY asked to demo the whole flow including a guarded swap, keeping the current user flow. Added for that:
- Simulation and decision now **always run** (six reports, six signatures, stress test). An open red-team challenge is an explicit policy reason, so the analysis still says REVIEW honestly.
- SaucerSwap quotes last **120 s** (was 30 s), so review plus the HCS decision fit before expiry.
- `ENABLE_DEMO_REVIEW_OVERRIDE` (off by default, needs `ENABLE_TESTNET_EXECUTION`): the owner may execute a **REVIEW** decision, never REJECT. Only the risk verdict and stress readiness are set aside. Consent, flags, six verified identities and signatures, forecast proof, quote expiry, the HCS decision receipt, agent caps, kill switch and the transaction guard all still apply. The HCS decision carries `policyVersion …+testnet-demo-override` and the note "TESTNET DEMO OVERRIDE…", shown in the approval reasons. **This departs from AGENTS.md section 1**; see FEEDBACK.md.

### Settings for the demo run (restart `npm run dev` after editing)

```
PREDICTION_WINDOW_SECONDS=600
ENABLE_TESTNET_EXECUTION=true
ENABLE_AUTONOMOUS_EXECUTION=true
ENABLE_DEMO_REVIEW_OVERRIDE=true
```

Set all three flags back to `false` straight after the demo.

### Steps

1. `/agents`: six identities and track record.
2. Hedera Testnet, HBAR → SAUCE, **1 HBAR, slippage 1%** (the agent lane refuses more than 3%; 10 HBAR per swap cap).
3. Wait for the analysis (~20 s): six reports, forecast on HCS, policy REVIEW with its reasons.
4. Within about 90 s of the analysis finishing: tick **both** boxes (HCS decision + guarded swap), Approve.
5. Approval shows CONFIRMED: decision on HCS (with the override note), agent swap receipt from `0.0.11755482`.
6. About 20 minutes later: Brier score on the request and on `/agents`.

If step 5 is INELIGIBLE, the reasons list shows which non-overridable check failed (for example an expired quote or an unverified signature); run a fresh analysis.

## Earlier plan: option A (superseded)

Decided by FY, 2026-12-06, before the override was requested.


Show the whole AURA flow up to the **correct REVIEW decision** and the later **Brier score**, then show a real SaucerSwap swap from earlier evidence. No policy threshold or HTS rule is changed for the demo.

Why AURA does not approve HBAR → SAUCE (first live run, investigation `6545db82…48eb`, 2026-12-06 12:41 UTC):
1. Every HTS token gets "HTS key ownership, authority isolation and backing verification unavailable" (`src/modules/ai/policy.ts`), and the red-team always challenges it. Human review is required, so simulation and decision are skipped: 4 of 6 reports, no stress test.
2. Weighted risk is at least 31 (market 85 because SAUCE testnet volatility is 100/100), and LOW_RISK needs under 30.
3. Execution flags were off, and the 30-second quote had expired before approval.

That run already proved, live: 6/6 ENS identities resolved, a SaucerSwap quote bound to the request, 3/3 specialist signatures verified, **forecast committed on HCS topic `0.0.11750180` sequence 3**, owner review, **decision anchored on HCS sequence 4**, evaluation scheduled for after 13:14:06 UTC.

### Demo script (option A)

1. `/agents`: six live ENS identities and their track record.
2. Run HBAR → SAUCE, 1 HBAR. Walk the stage tracker and graph: specialists, signatures, **forecast on HCS (HashScan link)**, red-team challenge, human review.
3. Approve with audit consent: **decision on HCS**. Show the INELIGIBLE reasons as the safety gate working: the policy will not trade an unverified HTS token in a volatile market.
4. Real swap evidence, separate from the guard: operator smoke swap `0.0.11755482@1796531318.172794718`, SUCCESS, 1 HBAR → 55,175,906 raw SAUCE (minOut 54,624,146), fee 0.2446 HBAR, reconciled CONFIRMED (FEEDBACK.md). Say clearly that it **bypassed the AURA guard**; it shows the execution adapter works, not that AURA approved it.
5. About 20 minutes after step 2: open the saved request (or the 12:41 run). **Reveal, score and publish** shows the Brier score; `/agents` shows the market agent evaluated.

Keep `ENABLE_TESTNET_EXECUTION` and `ENABLE_AUTONOMOUS_EXECUTION` **false** for option A. Set `PREDICTION_WINDOW_SECONDS=600` before the demo run.

## Which lane can reach a swap today

| Lane | Market data | Liquidity data | Can policy reach LOW_RISK? |
|---|---|---|---|
| **Hedera Testnet → SaucerSwap (SAUCE `0.0.1183558`)** | SaucerSwap Testnet candles: 72 hourly + live 5-minute price (checked 2026-12-06) | 24 hourly candles with liquidity | **No, under the current policy**: HTS key verification is always missing, and SAUCE volatility keeps weighted risk at 31 or more (live run 2026-12-06) |
| Ethereum Sepolia → Uniswap | **None**. `loadLiveObservations` returns only Etherscan security facts | **None** | **No**. Market report is unavailable, so no forecast and no APPROVE |

So neither lane reaches a guarded swap today. Hedera runs everything except the swap (forecast, decision, score); Sepolia stops earlier because it has no market data. A guarded swap needs a team policy decision (for example an HTS key verifier or a reviewed-token rule, with a policy version bump) and a Sepolia market/liquidity provider.

## Settings for the demo (in `.env.local`, restart `npm run dev` after editing)

| Setting | Demo value | Why |
|---|---|---|
| `ENS_AGENT_KEYS_JSON` | One line, single-quoted, six roles | Verified 2026-12-06: all six addresses match their `*.wendy123.eth` records |
| `PREDICTION_WINDOW_SECONDS` | `600` | Score appears about 19 minutes after the analysis (3 min start delay + 10 min window + 6 min for the closing candle). Default is 1800 |
| `ENABLE_TESTNET_EXECUTION` | `true` **only during the demo** | Execution gate |
| `ENABLE_AUTONOMOUS_EXECUTION` | `true` **only during the demo** | Needed for the Hedera agent swap; set both back to `false` afterwards |

## Flow to show

1. Connect MetaMask, sign in.
2. `/agents`: six identities read live from ENS, with their track record (committed, evaluated, Brier, coverage).
3. New investigation on Hedera Testnet, HBAR → SAUCE, small amount.
4. Stage tracker: discovery → quote → sources → market/security/liquidity → signatures → **forecast commitment (HCS link)** → red-team → simulation → decision.
5. Decision APPROVE → review panel → tick audit + execution consent → HCS decision message → agent swap on SaucerSwap → verified receipt.
6. About 19 minutes later: request shows **Evaluation: Forecast scored, Brier X**; `/agents` market row updates.

## What each piece is

- **Forecaster**: `aura-volatility-baseline@1.0.0`, a deterministic statistical baseline (realised volatility, driftless log-normal, ±2% band). It is **not** a trained model and must not be described as one. Parameters are bound by hash in the forecast's `methodVersion`.
- **Economics**: recorded as `NOT_APPLICABLE` because no AURA service fee is charged (WEB-07 off). If a fee is introduced, the fee-benefit comparison must PASS again.
- **Scoring**: close of the last whole five-minute SaucerSwap Testnet candle ending at or before the window end, the same source the forecast used. Missing price or proof retries up to four times, five minutes apart, then the schedule blocks.

## Fallback if the live run does not reach APPROVE

Show the analysis, six signed reports, the forecast commitment on HCS, and the approval panel listing the exact blocking reasons. That still demonstrates the safety design truthfully.
