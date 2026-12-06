# AURA specialist analysis — current implementation

The specialist baseline uses deterministic TypeScript analytics, not LLM prompts and not pretrained weights. No pretrained model is installed. Heuristic strength scores are not calibrated probabilities. The earlier GPT-4/training claims in this file were inaccurate.

## Execution path

`agents/investigation-graph.ts` constructs an actual LangGraph StateGraph:

1. A trusted server observation adapter supplies data for an explicit token on chain 296 or 11155111. No adapter means unavailable evidence.
2. Market, Security and Liquidity run in parallel. Explicit reducers reject colliding state writes and merge errors without overwriting peers.
3. Red-team checks source freshness and missing coverage. Differing specialist recommendations are not automatically factual contradictions.
4. Simulation evaluates every fixed question in `simulation/questions.ts`.
5. Decision synthesizes all five reports. It retains a PARTIAL synthesis when primary evidence exists but trade/scenario inputs are incomplete; no aggregate risk or approval is invented.
6. Versioned deterministic policy checks validated report slots, source timing, required measurements and risk boundaries. Risk weights use integer units before division. A LOW_RISK analytical recommendation still yields final REVIEW while live identity, signature and audit gates are unconnected; no runtime APPROVE is emitted. Execution eligibility is always false in this internal analysis path.

The node wrapper validates report schemas and role/output ownership, limits each node to one attempt and a bounded timeout, and converts failures to explicit unavailable slots. Provider/inference implementations must honor the supplied AbortSignal; a JavaScript timeout cannot stop arbitrary non-cooperative code. There is no durable workflow, signing, checkpoint persistence or transaction side effect in this graph.

The investigation POST now invokes the graph after signed login, origin validation and persistent rate limiting. Missing provider data fails closed per specialist. Public `/api/analysis-preview` analyzes the explicitly identified Testnet wrapped-HBAR token 0.0.15058 using SaucerSwap Testnet hourly/latest candles and Mirror Node HTS controls, without private data or authorization. Native HBAR requests are explicitly labeled as wrapped-market context, not a native swap quote or execution allowlist. Network fee exchange rates are never substituted for market candles. Do not pass observation payloads from a browser directly to this graph. The service factory still has unconfigured adapters; this code does not implement the shared `AIService` contract or claim LIVE provenance.

## Evidence requirements

`evidence.ts` defines AI-private Zod schemas. Observations bind chain, token, source timestamp, block reference and payload digest. Inputs must be finite, nonnegative/positive as appropriate, with ordered unique price history and a recent last sample. Mainnet, foreign tokens, future/stale timestamps and unknown fields are rejected. Attribution metadata is not cryptographic proof that a provider is honest.

Market uses observed price/history and optional observed volume. Missing volume is unconfirmed, not zero. Indicators retain valid zero RSI and handle flat bands. All weights remain explicitly heuristic.

Security screens only supplied facts. For HTS tokens, a separate control-screen method reports observed admin/freeze/wipe/supply key presence, deletion and pause status without pretending that explorer source verification applies to HTS. Wrapper backing and key ownership remain unverified. Missing provider data remains unknown. Source-pattern screening only runs when source is supplied. It does not prove contract safety, and holder/permission checks are not claimed without adapters.

Liquidity uses observed depth and turnover. It never synthesizes depth, historical TVL or volume history from price. TVL heuristics are not Uniswap V3 executable depth or a real quote. Missing trend or quote measurements stay unavailable. Provider quote integration belongs to the Web3 owner.

## Fixed simulation stress catalog

`stress-100/1.0.0` contains exactly 100 distinct questions with stable S001–S100 IDs, ten per category: benefit, price, slippage, gas, fees, liquidity, expiry, loss, coverage and combined shocks. Catalog constants define hypothetical assumptions; they are not observed prices, event probabilities or generated demo results.

S001 is exactly: **can the user get the benefit more that they paid**

The economic evaluator uses integer USD micro-units and BigInt:

- Total paid = principal + gas + protocol fee + service fee + transfer fee + exit fee.
- Net benefit = scenario gross output value − total paid.
- S001 passes only when net benefit is strictly positive. Break-even fails this question.
- Gross output must be valued before every separately itemized cost. Adapter authors must normalize quotes to avoid double counting costs already netted in provider output.
- An observed zero fee is allowed; an absent fee is unavailable.
- Shocks compound on output, round output down and costs up. Each scenario is independent; mutually exclusive scenario losses are never summed as expected loss.
- Pool-withdrawal questions test trade/remaining-TVL sensitivity, not recomputed concentrated-liquidity slippage.
- Quote-delay checks require expiry strictly after hypothetical execution time.

Every question returns PASS, FAIL or UNAVAILABLE with reasons, assumptions and exact economic metrics where calculable. All 100 results are retained even when observations are missing. Simulation retains a PARTIAL report when some checks are evaluated and others need inputs, and abstains if no question can be evaluated; its available risk score is the fraction of failed sensitivity checks, not the probability or magnitude of financial loss. No outcome is a guarantee of benefit or real-world profit, and testnet valuations do not establish realizable profit.

## Pretrained integration boundary

The user requested a boundary and has no model/checkpoint yet. `pretrained-market.ts` accepts an operator-approved manifest, artifact bytes and a trusted inference implementation. It does not download or execute remote model code.

The manifest binds artifact SHA-256, model/version, chain/token, feature version and sampling interval, price-range target and horizon, ordered disjoint training/evaluation windows, dataset digest, sample count and held-out Brier result against a baseline. The operator pins the SHA-256 of the parsed manifest's canonical JSON after reviewing the underlying evaluation evidence. Metadata checks cannot prove an evaluation really happened.

`returns-20/v1` features are 20 consecutive natural-log price returns, oldest to newest, at the exact declared sampling interval. Inference outputs a finite probability in [0,1], converted to integer basis points and bound to the observation and range. Future models must be trained for these exact features/target or introduce an explicitly reviewed version. This is a bounded integration contract, not a claim that this feature set is sufficient for useful forecasting.

The graph accepts the adapter through `marketPredictor`. Absent inference produces no learned prediction. Failed inference records an explicit error and retains the named technical baseline. A successful learned result is unsigned/uncommitted and cannot authorize signing, trading or scoring. Actual checkpoint selection, training provenance, license review and independently reviewed held-out evaluation remain pending.

## Tests and integration gate

Run `npx vitest run tests/unit/ai-*.test.ts` or `npm test` from the repository root. Fixtures and synthetic inference bytes exist only under `tests/`. The graph integration test executes all actual specialist nodes on test-only observations, including all 100 scenario evaluations; it is not live acceptance evidence.

Before enabling the API: connect authenticated/rate-limited orchestration, trusted network-specific provider adapters, approved shared-schema mapping and persistence. Then integrate ENS discovery/signing/historical verification through the injected shared service, HCS commitments and independent durable evaluation. None of those proofs can be replaced by a graph state flag.

Implementation references: [LangGraph Graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api). The installed package declarations and executable tests also verify the Annotation/StateGraph API used here.

The analysis UI plots actual USD candle observations against UTC timestamps, known heuristic risk scores, and evaluated/missing stress coverage. Unknown scores are never plotted as zero. Daily volume requires 24 contiguous closed hourly candles, not a partial sum labeled as a full day. Source acquisition completes before the graph timestamps and validates observations, so fresh provider evidence is not rejected as future-dated.

## Stress validation and decision readiness

Every case now has a separate binary `validationStatus`. PASS means the required observation/check satisfies its requirement. FAIL is explicitly classified as MISSING_EVIDENCE or SCENARIO_LIMIT. Underlying financial `status` stays UNAVAILABLE when it cannot be calculated; validation failure does not manufacture a loss, fee, quote or benefit value. Evidence-presence questions themselves return FAIL when the required observation is absent. HTS controls count as security evidence, without pretending they are explorer source verification.

`stressResults.validation` exposes passed/failed totals, missing-evidence failures, measured breaches and `decisionReady` (required evidence completeness). Completeness is not a safety or profitability guarantee. Simulation/Decision report these counts. Analysis policy 2.1.0 withholds a favorable assessment for measured breaches even at low weighted specialist risk, and missing stress evidence blocks readiness. Critical observed violations can still reject; no stress result bypasses ENS/HCS/intent authorization.

The public token-level analysis has no proposed trade amount, executable quote or itemized costs. It therefore fails the relevant validation gates while leaving economic outcomes unknown. Supplying a user-selected amount/pair and real quote/cost evidence is required to turn those outcomes into genuine economic passes/failures. No default trade or manufactured fee is supplied merely to populate a chart.
