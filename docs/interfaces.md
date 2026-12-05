# AURA Shared Interfaces (`BASE-02`)

**Review status:** draft implementation; not a jointly approved contract freeze. Existing service signatures are unchanged by the foundation hardening.

**Schema version:** `1.0.0` (`SCHEMA_VERSION` in [schemas.ts](../src/shared/schemas.ts))

## Module Boundaries

- [types.ts](../src/shared/types.ts) & [schemas.ts](../src/shared/schemas.ts): Zod schemas and inferred TypeScript types shared across AI (`src/modules/ai/`), ENS (`src/modules/ens/`), Web3 (`src/modules/web3/`), workflows (`src/workflows/`), and API routes.
- [interfaces.ts](../src/shared/interfaces.ts): Service contracts `AIService`, `ENSService`, and `Web3Service`.
- [services.ts](../src/lib/services.ts): Server-only factory wiring injected adapters. Default unconfigured adapters fail closed with `ServiceUnavailableError` (HTTP `503`), never synthetic runtime data.
- Person 2 (`ENSService`) and Person 3 (`Web3Service`) must never import each other directly.

## Canonical Commitment Protocol v1

Implemented in [canonical.ts](../src/shared/canonical.ts):

1. Canonicalization uses RFC 8785 (`canonicalize@5.1.0`) and rejects `undefined`, `BigInt`, and non-finite numbers.
2. Prediction commitments hash UTF-8 canonical JSON of `{ domain: "AURA_PREDICTION_V1", signedPrediction, salt }` with lowercase SHA-256 (`64` hex chars), where `salt` is `32` lowercase hex-encoded random bytes (`64` hex chars).
3. Shared test fixtures and deterministic commitment test vectors live strictly in [contracts.ts](../tests/fixtures/contracts.ts) and are never imported by `src/`.

## Key Invariants

- Raw token amounts and block numbers are decimal strings.
- Hedera consensus timestamps require exact `seconds.nanoseconds` strings (`^\d+\.\d{9}$`).
- `ApprovedTradeIntent` strictly requires `provenance: "LIVE"`.
- Non-verified `EvidenceRef` entries must provide an explicit `unavailableReason`.

## Required review before BASE-02 freeze

The current Zod types establish shapes and some invariants; they are not signature verification, policy authorization or live proof. WY, FY and Wendy must agree on and test the remaining invariants before dependent integration is accepted:

- Bind intent and unsigned-transaction network, chain ID and execution mode consistently. `TradeRequest` already checks network/mode; the intent and unsigned transaction shapes do not yet enforce the corresponding relation.
- Bind report roles to identity roles and the authoritative roster; normalize ENS names and enforce the configured Sepolia identity chain/domain. A syntactically valid address or signature is not a verified identity.
- Validate prediction price ordering, units, source rules and commit/observation timing; bind signed hashes to the exact canonical unsigned payload. Confirm role/source/roster rules and test vectors together.
- Require internally consistent verified receipt/reveal/outcome states. Test-fixture provenance is accepted by several data shapes; runtime policy and transaction guards must reject it. `LIVE` is a claim requiring provider verification, not a self-authenticating label.

No shared schema refinement or schema-version change was made in this session because the baseline requires affected owners' approval. Record that approval and the version decision here and in `FEEDBACK.md`, then update schemas, fixtures and negative tests together. Until then, do not issue execution intents or describe BASE-02 as frozen.

## Person 1 history read contract

`GET /api/investigations` is a private status-summary API, separate from the three module service interfaces. It requires the server session, accepts only bounded `limit` and opaque `cursor`, and always queries by the session wallet. `src/lib/history-schema.ts` defines its client-safe response: `items` containing investigation ID, network, creation time and three independent lifecycle states, plus `nextCursor` or null.

Persistence writers must store a lowercase top-level `userAddress` and the summary fields using the existing state enums. The read projection excludes all other fields and validates the result again before response. `401` means missing/expired session, `400` means invalid query/cursor, and `503` means an unavailable or invalid storage result. Only a successful database read with no records returns an empty list. Responses are private and uncached. This adds no signing, execution or reveal authorization and changes no module service signature.
