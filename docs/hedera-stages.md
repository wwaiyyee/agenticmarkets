# FY — Web3/Hedera implementation checkpoints

2026-12-06: FY explicitly confirmed ownership of Web3/Hedera and requested one stage at a time, with a plan and checkpoints before implementation. This clarification governs FY's work on `fy`; it does not assign another contributor's role or modify either frozen baseline. Existing shared dependency changes remain with the integration lead for review.

## Sequence

| Stage | Tasks | Implementation and acceptance checkpoint |
|---|---|---|
| 1. Read-only readiness | Part of F-04 | Public testnet RPC reports 296; mirror validates responses; configured audit account exists, is not deleted and has a positive observed balance. Missing settings are explicit blockers. Signer ownership is not claimed. |
| 2. HCS message | WEB-01 / F-04 | Add a version-verified SDK client and restricted topic setup, then verify one authorized message against the mirror: exact bytes, topic, sequence and consensus timestamp. Persist/reconcile uncertain submissions before any retry. Missing/delayed/mismatched proof cannot pass. |
| 3. Commitment and reveal | WEB-02 | Persist original signed payload and random salt before submission; commit the canonical hash, enforce timing, then verify reveal. Independent known vectors, tampering and duplicate/recovery tests must pass. BASE-02 approval and ENS signing are dependencies. |
| 4a. Uniswap quote | F-03 / WEB-03 | Verify actual Sepolia support, one liquid pair, token decimals, router/ABI and quote expiry. Produce and inspect real transaction construction without submitting a swap. |
| 4b. SaucerSwap quote | F-04 / WEB-04 | Verify actual testnet router/token configuration, associations, liquidity and quote math independently of Uniswap. No assumed mainnet-to-testnet substitutions. |
| 5a. User-signed execution | WEB-03 / WEB-05 | Guard every approval/permit/swap against server intent and verified audit; explicitly authorized Sepolia swap; verify intended action and actual receipt. Rejection/expiry/duplicate/unknown outcomes covered. |
| 5b. Project execution | WEB-04 / WEB-05 | Separate restricted project signer, opt-in, atomic caps and kill switch; explicitly authorized SaucerSwap testnet swap; receipt verification and uncertain-outcome reconciliation. |
| 6. Integration | WEB-06 / INT-01 / INT-02 | Authenticated APIs/UI consume real services. Predictions remain independently scheduled and evaluated when trades fail or are rejected. No unverified path is presented as complete. |

Each implementation stage ends in focused tests, a reviewed diff, an atomic commit and an evidence/blocker update. Live checks require actual provider results, not test fixtures. Stage 1 does not satisfy all of F-04. Keep both execution flags off until the guarded execution stages. Obtain explicit authorization for paid operations, permissions changes and swaps after the exact operation, signer and cap are prepared.

## Stage 1 command

From the repository root, use the repository-supported Node 22.23.4/npm 10.9.9 environment. No new dependencies are required. Copy the relevant settings from `.env.example` into an untracked `.env.local`; do not paste keys in chat or command-line arguments.

```bash
node --env-file-if-exists=.env --env-file-if-exists=.env.local scripts/hedera/preflight.mjs
npm test -- tests/unit/hedera-preflight.test.ts
```

The script imports only Node's URL utility and the existing Zod package. It does not start Next.js or generate agent files. It sends `eth_chainId` to the public testnet RPC and GET requests to the public testnet mirror. Requests time out after eight seconds, do not follow redirects and are not automatically retried. No SDK signer, wallet prompt, transaction, permission mutation, balance transfer or contract call is available.

Settings:

- `HEDERA_ACCOUNT_ID`: native `0.0.x` ID of the dedicated project audit payer, not an EVM address. Account lookup uses `transactions=false`.
- `HEDERA_PRIVATE_KEY`: checked for presence only; never printed, parsed, signed with or transmitted. The next stage must separately verify key/account matching and permissions.
- Optional `HEDERA_AGENT_ACCOUNT_ID`: if supplied, must be a different numeric account ID. Its balance/key are not checked in this stage.
- `HEDERA_MIRROR_URL` and `NEXT_PUBLIC_HEDERA_TESTNET_RPC_URL`: may be empty to use the documented public testnet endpoints, or match those exact endpoints. Custom endpoints need review; there is no silent substitution.
- Optional `HEDERA_NETWORK`: must be `testnet` if set. Both execution flags must be absent/empty or `false`.

Exit code 0 means only the listed preflight checks passed. Exit code 1 means blocked or failed. Even a passing result always includes `signingKeyVerification: NOT_PERFORMED`, `hcsSubmission: NOT_PERFORMED`, and `executionAuthorized: false`. A positive mirror-observed balance does not establish current fee sufficiency or account ownership. Mirror timestamps are retained exactly; this diagnostic does not establish freshness suitable for execution.

## Live evidence — 2026-12-06, Asia/Kuala_Lumpur

Public-only checks returned:

- RPC chain ID: `296` (`0x128`).
- Mirror supply response: valid string tinybar fields; observed supply timestamp `1796494440.579443368`.
- User-provided public EVM address resolved on Testnet to native account `0.0.11749638`, not deleted. Mirror balance: `51000000000` tinybars (510 testnet HBAR), balance timestamp `1796494215.348925244`.
- Running the preflight with only that native ID produced connectivity/account PASS and key-presence BLOCKED, exit 1 as intended. This account lookup does not designate the user's wallet as a backend signer.

No private key was stored or used. The key disclosed in chat must be treated as exposed; configure a fresh dedicated project audit signer privately before the next stage. HCS topic creation/submission, key matching and trading-account readiness remain NOT RUN. These public observations are point-in-time evidence, not fixtures or future runtime defaults.

## Sources verified for this stage

- [Official Hedera JSON-RPC network reference](https://docs.hedera.com/evm/tutorials/intermediate/json-rpc-connections/index#network-reference)
- [Official Testnet mirror endpoint](https://docs.hedera.com/operators/mirror-node/index#testnet)
- [Mirror network supply response](https://docs.hedera.com/api-reference/network/get-the-network-supply)
- [Mirror account lookup by native ID or EVM address](https://docs.hedera.com/api-reference/accounts/get-account-by-alias-id-or-evm-address)

HCS and Hiero CLI skill instructions were inspected; HCS guidance is available in the installed catalog. No CLI installer or fresh skills installer was run. Installed skills do not prove SDK or protocol integration.

## Stage 2a — local signer binding

```bash
node --env-file=.env.local scripts/hedera/verify-signer.mjs
```

This diagnostic supports raw 32-byte ECDSA keys with an optional `0x` prefix. It derives only a public key locally, then compares it to the mirror's current account key. A rotated account's immutable EVM alias cannot override a mismatched current key. Unknown, ED25519 and composite keys fail closed rather than being guessed. No signature is made, and neither private key nor parser/provider errors are printed.

On 2026-12-06 FY configured the supplied account/key locally and explicitly asked to continue. The diagnostic returned `HOLLOW_ALIAS_MATCH` for `0.0.11749638`: the local key derives the account's EVM alias, but the mirror reports `key: null`. Its BLOCKED exit is intentional, not an incorrect-key diagnosis. An authorized first transaction paying from and signed by this ECDSA account can complete it; that state change has not been performed. This does not verify HCS permissions.

Sources: [Hollow account completion](https://docs.hedera.com/evm/development/accounts#how-completion-works), [Hedera compressed ECDSA keys](https://docs.hedera.com/reference/protobuf/basic-types/key).

## Stage 2b — restricted setup command

Run from repository root with Node 22.23.4:

```sh
node --env-file=.env.local scripts/hedera/hcs-setup.mjs --plan
node scripts/hedera/hcs-setup.mjs --reconcile
```

Default mode is `--plan`: public read-only checks and a local public plan, no signing. The private `.env.hcs-setup/` journal is already covered by `.gitignore`; keep it across restarts. Creation and message reservation files must never be deleted to retry a payment. A crash before signing still leaves a blocking reservation because the next process cannot safely infer what happened.

`--apply <approved-plan-hash>` is available only after explicit authorization. It creates one restricted topic (maximum 2 HBAR fee) and sends one public setup message (maximum 1 HBAR fee), on Testnet only. Keys and fees are fixed; the payer is explicitly the 90-day topic renewal account. The combined 3-HBAR limit covers these transactions, not future renewal charges. Creation may complete the configured hollow account. There are no swaps or approvals in this command.

Before the message, actual mirror topic state must match the creation and plan; its admin/submit keys must be restricted and custom fees/fee-schedule key absent. Unknown submissions are reconciled by their saved transaction IDs without fresh paid attempts. A VERIFIED result includes exact topic, transaction, message, sequence and timestamp evidence, but is not forecast or trade authorization. See `web3-handover.md` for the saved public plan and current authorization state.
