# Full-flow demo runbook (testnet only)

Status: code paths exist and are unit-tested; **no live end-to-end run has been done yet**. Each live step below needs the owner's explicit go-ahead on the day (HCS messages and swaps are real testnet transactions).

## Which lane can reach a swap today

| Lane | Market data | Liquidity data | Can policy reach LOW_RISK? |
|---|---|---|---|
| **Hedera Testnet → SaucerSwap (SAUCE `0.0.1183558`)** | SaucerSwap Testnet candles: 72 hourly + live 5-minute price (checked 2026-12-06) | 24 hourly candles with liquidity | **Possible**, depends on the live risk scores |
| Ethereum Sepolia → Uniswap | **None**. `loadLiveObservations` returns only Etherscan security facts | **None** | **No**. Market report is unavailable, so no forecast and no APPROVE |

So the full flow (forecast → approve → swap → score) runs on **Hedera**, through the autonomous agent lane (`0.0.11755482`). The Sepolia MetaMask lane can be shown up to the honest "blocked" state, or after a Sepolia market/liquidity provider is added (open item).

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
