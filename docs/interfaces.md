# AURA Shared Interfaces (`BASE-02`)

**Schema version:** `1.0.0` (`SCHEMA_VERSION` in [schemas.ts](file:///Users/chloelee/wy/agenticmarkets/src/shared/schemas.ts))

## Module Boundaries

- [types.ts](file:///Users/chloelee/wy/agenticmarkets/src/shared/types.ts) & [schemas.ts](file:///Users/chloelee/wy/agenticmarkets/src/shared/schemas.ts): Zod schemas and inferred TypeScript types shared across AI (`src/modules/ai/`), ENS (`src/modules/ens/`), Web3 (`src/modules/web3/`), workflows (`src/workflows/`), and API routes.
- [interfaces.ts](file:///Users/chloelee/wy/agenticmarkets/src/shared/interfaces.ts): Service contracts `AIService`, `ENSService`, and `Web3Service`.
- [services.ts](file:///Users/chloelee/wy/agenticmarkets/src/lib/services.ts): Server-only factory wiring injected adapters. Default unconfigured adapters fail closed with `ServiceUnavailableError` (HTTP `503`), never synthetic runtime data.
- Person 2 (`ENSService`) and Person 3 (`Web3Service`) must never import each other directly.

## Canonical Commitment Protocol v1

Implemented in [canonical.ts](file:///Users/chloelee/wy/agenticmarkets/src/shared/canonical.ts):

1. Canonicalization uses RFC 8785 (`canonicalize@5.1.0`) and rejects `undefined`, `BigInt`, and non-finite numbers.
2. Prediction commitments hash UTF-8 canonical JSON of `{ domain: "AURA_PREDICTION_V1", signedPrediction, salt }` with lowercase SHA-256 (`64` hex chars), where `salt` is `32` lowercase hex-encoded random bytes (`64` hex chars).
3. Shared test fixtures and deterministic commitment test vectors live strictly in [contracts.ts](file:///Users/chloelee/wy/agenticmarkets/tests/fixtures/contracts.ts) and are never imported by `src/`.

## Key Invariants

- Raw token amounts and block numbers are decimal strings.
- Hedera consensus timestamps require exact `seconds.nanoseconds` strings (`^\d+\.\d{9}$`).
- `ApprovedTradeIntent` strictly requires `provenance: "LIVE"`.
- Non-verified `EvidenceRef` entries must provide an explicit `unavailableReason`.
