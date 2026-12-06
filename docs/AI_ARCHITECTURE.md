# AURA investigation workflow — implementation and remaining gates

Status: IN_REVIEW, 2026-12-06. This describes implemented code, not live acceptance. The frozen product and safety baselines remain authoritative.

## Entry and persistence

Open `/workflow` to submit an authenticated exact trade request through the existing trade form. The server binds the wallet owner, testnet, destination, raw amount and slippage to an idempotent MongoDB record. ENS discovery uses the configured roster; unresolved identities remain unavailable. A live provider quote is checked against the original request and actor. Market/security/liquidity observations are validated before graph execution.

Vercel Workflow owns durable admission and the Node step. Only the opaque record ID enters workflow arguments. MongoDB stores public report checkpoints, stage status/timestamps, the actual compiled graph topology, events, report versions and final output. Private forecast preimages and salts are excluded from these public projections. Private results remain owner-scoped and uncached.

An uncertain enqueue leaves a waiting record and uses the same admission key on reconciliation. It does not launch a duplicate inline graph. Without a configured dispatcher, the existing inline harness can still run the same graph. Node report checkpoints support inspection; they are not a LangGraph execution-resume checkpointer. Automatic replay of an interrupted graph is deliberately disabled. Live restart acceptance remains outstanding.

## Actual orchestration

The UI renders nodes and edges exported by `getGraphAsync()` on the compiled LangGraph, and retains its Mermaid source. Identity discovery, request-bound quoting and provider collection precede the graph and have separate persisted stage cards.

```mermaid
flowchart TD
  request[Authenticated exact trade request] --> reserve[Persist owner-bound request]
  reserve --> workflow[Vercel Workflow admission]
  workflow --> ens[Discover configured ENS identities]
  ens --> quote[Fetch and bind exact-trade quote]
  quote --> sources[Collect and validate provider observations]
  sources --> market[Market]
  sources --> security[Security]
  sources --> liquidity[Liquidity]
  market --> merge[merge_commit: join findings]
  security --> merge
  liquidity --> merge
  merge --> sign[sign_reports]
  sign --> commit[commit_prediction: server boundary]
  commit --> collaborate[collaborate_agents]
  collaborate --> redteam[redteam]
  redteam -->|Missing evidence; retry available| retry[targeted_reinvestigation]
  retry -->|Refresh facts; validate and sign revisions| redteam
  redteam -->|Unresolved or retry exhausted| human[human_review]
  redteam -->|No unresolved challenge| simulation[simulation]
  simulation --> decision[decision]
  decision --> policy[evaluate_policy]
  human --> policy
  policy --> record[record_final_decision]
  record --> report[return_report]
  report --> save[Persist result and return to owner]
  save --> review[Owner review]
  review --> gates[Separate proof, intent and transaction guards]
```

The parallel specialist join waits for all three branches. Initial specialist report signing follows the join. Red-team, Simulation and Decision reports are signed after generation when their own source-backed identity/signing service is available. An unavailable signer produces an explicit failure state; it cannot establish execution attribution.

`commit_prediction` is an explicit integration boundary. The current application does not wire a live signed forecast/commitment adapter there. It therefore persists WAITING, continues analytical review, and withholds execution. A returned callback alone is not treated as verified HCS proof. The callback runs once before adversarial review, not again during research retries; committed forecasts must never be rewritten.

## Evidence challenge and retry behavior

Red-team creates typed challenges for missing volume, contract source, trade-specific impact and unverified HTS authority/backing. Retries are server-bounded to an integer from zero to two. A retry refreshes provider observations, validates them and reruns the challenged specialists through the same report validation/signing boundary. A favorable model recommendation alone cannot resolve missing facts. Original analytical report versions remain stored; revision histories reference the challenges they address.

Persistent missing evidence routes to human review. Simulation and Decision get explicit unavailable/skipped states; they do not claim to have run. The deterministic policy still runs so observed critical violations can produce REJECT. Otherwise missing evidence remains REVIEW. Human acknowledgment cannot upgrade REVIEW into execution authority.

Market, Security, Liquidity, Red-team, Simulation and Decision use bounded read-only analysis. The quantitative agents do not fabricate model output. Optional configured OpenAI peer enrichment is structured and budgeted; absent configuration produces no model success. Unknown risk remains unknown in peer messages. The model cannot issue a transaction intent, override policy or invoke a signer for trading.

## Report and Web3 handoff

Saved exact-trade views show the compiled graph, stage reasons/timestamps, all retained stage events, peer messages, challenges, full agent findings and evidence, each role's signature state/envelope, and report version histories. Original source references remain visible. Pending HCS proof is visible rather than inferred from graph completion.

The analytical policy currently returns REVIEW or REJECT, with LOW_RISK as an analytical assessment rather than execution authorization. Final report generation cannot turn economics or LOW_RISK into APPROVE. The separate typed approval workflow can only authorize a trade after all required policy, immutable forecast, historical identity, verified HCS decision proof, current quote and server-stored intent guards pass.

Legacy token-only investigations lack exact amount/quote/intent binding. Their review endpoint records acknowledgment only. Their swap endpoint refuses execution. Neither endpoint submits HCS or a swap as a side effect of acknowledgment.

## Remaining release blockers

- Owner-reviewed F-05 historical observation source, sampling rule and outcome reproduction evidence.
- Live original forecast signing/verification, immutable private preimage persistence, verified HCS commitment and independent evaluation admission/reconciliation.
- Verified final-decision HCS anchoring bound to the exact report and trade constraints before execution.
- Live ENS, MongoDB, Workflow interruption/restart, browser wallet and guarded testnet swap acceptance.
- Team resolution of the existing frozen baseline ownership mismatch; neither frozen file is modified or bypassed here.

The implemented WAITING/error states are deliberate. Graph completion, a report hash, fixtures, passing tests and a successful build do not satisfy those live gates. Full MVP release remains NO-GO while mandatory gates are unresolved.

## Verification

Run the repository's `npm ci`, lint, typecheck, test and build scripts. Live tests are opt-in and separate. See `FEEDBACK.md` for actual command outcomes and atomic commits; no acceptance item is marked DONE without human review.
