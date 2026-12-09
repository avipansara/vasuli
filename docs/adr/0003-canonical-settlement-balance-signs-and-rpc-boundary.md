---
status: accepted
date: 2026-08-18
decision-makers: Varun Yadav, Vasuli maintainers
consulted: Codex synthesis of the deployed Supabase RPC definitions, live settlement data, and settlement code
informed: Future Vasuli implementation agents and maintainers
---

# Adopt canonical settlement balance signs and one public commit RPC boundary

## Context and Problem Statement

Vasuli represents a relationship using direct-ledger balances, Group balances,
and non-cash scope transfers. A scope transfer changes the Group balance and
must apply the inverse change to the direct balance. The meaning of that change
must be identical in relationship projections, settlement previews, commit
validation, and reversals.

The deployed development project exposed a concrete failure. The app showed a
direct balance of `-30`, a Group balance of `+20`, and a net balance of `-10`.
It previewed a `$5` payment from the current user to the friend, but the
deployed commit RPC rejected it with
`SETTLEMENT_ALLOCATION_DIRECTION_INVALID`.

Inspection of the deployed functions showed two problems:

1. `get_friend_home_relationships` orients transfer deltas using the transfer
   participants, while the commit path orients them using the settlement
   operation actor/friend relationship.
2. The deployed commit path still delegates through three layers:
   `commit_settlement_operation` → `commit_settlement_operation_internal` →
   `commit_combined_settlement`.

These separate interpretations and layers allow the read model and write
validation to disagree. The existing cross-scope settlement decision in
[ADR-0001](0001-cross-scope-settlement-operations.md) establishes why scope
transfers exist; this ADR establishes how their signs are interpreted and how
the database command boundary is owned.

## Decision Drivers

* The user-visible balance direction must match the server-accepted settlement
  direction.
* Scope transfers must remain auditable, non-cash records rather than being
  hidden in payment rows.
* Commit validation and persistence must remain atomic and retry-safe.
* Existing settlement operations, payments, and scope transfers must remain
  readable and compatible.
* The deployed function definition, not an unapplied local migration, is the
  authority during rollout verification.
* Future agents need one explicit invariant instead of several sign rules
  inferred from individual queries.

## Considered Options

* Keep the current projection and RPC layers and patch individual failures.
* Make the client projection authoritative and weaken server validation.
* Define one canonical transfer-sign contract and consolidate the public commit
  boundary while keeping reversal and CRUD separate.
* Replace the settlement model with a general-purpose double-entry ledger.

## Decision Outcome

Chosen option: **Define one canonical transfer-sign contract and consolidate the
public commit boundary while keeping reversal and CRUD separate.**

The canonical invariant is:

> `signedGroupBalanceDelta` is the change to the current user’s Group balance.

> **Amended 2026-09-06 (ticket 09):** the durable convention is
> from-user-relative — delta is the change to the FROM-user's Group
> balance, inverse applied to direct (`viewer == from ? +delta :
> -delta`). The actor-relative reading above broke agreement with every
> stored row; see the Transfer-orientation correction below. No new
> transfer rows can be written (frozen), so this amendment governs
> readers and backfill only.

For a current-user Group balance of `+20`, a transfer with delta `-20`
produces a projected Group balance of `0` and applies an inverse `+20` change
to the direct balance. Transfer signs must be oriented by the settlement
operation’s actor/friend relationship when a projection needs to determine the
current user’s perspective. *(Superseded by the 2026-09-06 amendment above:
stored signs are relative to the `from` user.)*

The system will have one public settlement-commit RPC boundary. Private
database helpers may remain behind it, but authorization, current-balance
validation, allocation and transfer validation, idempotent operation creation,
persistence, and receipt construction must have one owner.

`reverse_settlement_operation` remains a separate command because reversal has
different lifecycle and authorization rules. Low-level settlement CRUD remains
separate from domain commands. Zero-net transfer-only commits may share the
commit boundary if their invariants are compatible; otherwise they may retain a
separate public entry point but must share canonical validation and sign rules.

### Consequences

* Good: Home, Friend detail, preview, commit, and reversal can agree on one
  balance direction.
* Good: A valid partial mixed-scope settlement is no longer rejected because a
  projection and RPC disagree.
* Good: Commit idempotency and transaction ownership become easier to reason
  about and verify.
* Good: Scope transfers remain explicit and auditable.
* Bad: The rollout requires additive migrations and live verification against
  the deployed function definitions.
* Bad: Existing legacy RPC layers must remain temporarily for compatibility
  until all consumers are migrated and verified. *(Removed in
  `20260818310000_remove_legacy_settlement_rpc_access.sql`.)*
* Neutral: This does not require a general double-entry accounting system.

## Implementation Plan

* **Affected paths**:
  * `supabase/migrations/` for the corrected relationship projection, shared
    settlement validation, commit boundary, and eventual legacy cleanup.
  * `services/settlement-service.ts` and its tests for the public module
    contract, preview/commit agreement, typed errors, and receipts.
  * `services/friend-detail-service.ts`, relationship projection services, and
    query seams for Home/Friend detail consistency.
  * Friend settlement route tests and cross-surface integration tests for
    partial, full, zero-net, and reversal flows.
* **Dependencies**: No new runtime dependencies.
* **Patterns to follow**:
  * Use `SECURITY DEFINER` RPCs with explicit `search_path` for atomic writes.
  * Preserve payment-intent idempotency and stale-balance validation.
  * Keep domain rules in the settlement module and database command boundary,
    not in route-specific callbacks.
  * Treat the deployed Supabase function definition and migration history as
    the production verification source of truth.
  * Use the existing fake RPC and query-client test seams before adding new
    abstractions.
* **Patterns to avoid**:
  * ~~Do not derive transfer sign from `fromUserId` alone when projecting a
    relationship.~~ Superseded by the 2026-09-06 amendment: the sign is
    relative to the `from` user.
  * Do not weaken server validation to accommodate an incorrect client
    projection.
  * Do not maintain independent sign or balance formulas in Home, Friend
    detail, preview, commit, and reversal.
  * Do not rewrite already-applied migrations or delete historical financial
    records.
  * Do not merge reversal and CRUD into a general-purpose settlement RPC.
* **Configuration**: No new environment variables or feature flags.
* **Migration steps**:
  1. Add regression coverage for the verified direct `-30`, Group `+20`,
     transfer `-20`, partial `$5` scenario.
  2. Correct the deployed relationship projection using an additive migration
     and verify Home/Friend detail direction.
  3. Introduce the consolidated commit implementation while preserving the
     current public contract and idempotency behavior.
  4. Migrate client and test consumers to the canonical public boundary.
  5. Verify positive-amount, zero-net, full-net, partial, and reversal flows
     against the development project.
  6. Revoke or remove obsolete functions only after live consumer and migration
     verification confirms they are no longer required.

### Verification

Status note — 2026-08-19: Local service coverage verifies canonical transfer
planning, Home/Friend projection parity, zero-net transfer payloads, explicit
RPC migration contracts, and repeated reversal receipt mapping. Authenticated
database-flow evidence for balance mutation, retry contention, reversal
projections, and cross-surface refresh is still required before these
verification boxes are checked.

- [ ] The live projection and commit path agree on the sign of every scope
  transfer.
- [ ] The direct `-30`, Group `+20`, transfer `-20`, partial `$5` scenario
  previews and commits with the correct direction.
- [ ] Opposite-direction and same-direction partial settlements preserve the
  correct remaining balances.
- [ ] Full-net and zero-net operations neutralize Group scopes without
  double-counting the direct ledger.
- [ ] Reversal restores the pre-operation projection for payments and transfers.
- [ ] Reusing a payment intent returns the original receipt; changed details
  produce the existing typed conflict.
- [ ] Home and Friend detail return matching direct, Group, total, and
  settleable balances for the same fixture.
- [ ] The live public function definitions and migration history match the
  intended rollout before legacy functions are removed.
- [ ] The repository settlement tests, type checks, lint, and precommit checks
  pass.

## More Information

### Implementation follow-up — 2026-08-19

The positive settlement path now has one authoritative public
`commit_settlement_operation` implementation. Zero-net transfer-only commits
retain `commit_zero_net_settlement_operation` because they contain no cash
allocation but share the same sign, authorization, idempotency, and transfer
contracts. *(Since ADR-0004, a naturally zero balance creates no write and
the app no longer calls this function.)* Reversal remains a separate command. The obsolete internal and
combined positive commit functions have been retired through additive
migrations.

Local migration-contract and settlement-module tests cover this topology. The
unchecked verification items above intentionally remain as the evidence needed
from authenticated database-flow and cross-surface rollout checks.

Related records:

* [ADR-0001 — Cross-scope settlement operations](0001-cross-scope-settlement-operations.md)
* [ADR-0002 — Settlement module consolidation](0002-settlement-module-consolidation.md)

The initial production diagnosis was verified against the deployed Supabase
function definitions and live rows in the development project. The local SQL
migrations were used for comparison, not as proof of deployed behavior.

### Reversal correction — 2026-09-05 (ticket 06)

This records a correction, not a new decision. The reversal guard derived the
post-operation balance from `SIGN` of the stored pre-balance, which fails for
group-only cash that moves opposite to the combined sign, and it compared only
the actor-oriented balance, rejecting the friend's own perspective. The live
`reverse_settlement_operation` now derives the post-operation balance from the
actual original cash direction relative to the operation actor and accepts
either participant's own current balance (negated for the friend). Public
signature, authorization, atomicity, retry receipts, and stale/later-activity
guards are unchanged; scope transfers remain neutral with swapped participants
and preserved deltas.

### Transfer-orientation correction — 2026-09-06 (ticket 09)

This records a correction, not a new decision. The canonical invariant above
is stated actor-relative, but every durable artifact is from-user-relative:
the committed rows, the group ledger engine, the pair totals, the validation
priors, the 20260818390000 projections, and the frozen ticket-04 backfill
conversion (which derives both cash legs from the from/to participants and
the sign of the delta). Migration 20260819010000 re-oriented the home/groups
readers to the operation actor, so a from-user-oriented row reads -31.00
server-side where the row set proves 0/0, and reversal rows (swapped
participants, preserved delta) double-count instead of cancelling. The live
readers (`get_friend_home_relationships`, `get_groups_home_summaries`, the
`commit_settlement_operation` allocation terms, `get_group_pair_totals`)
now apply deltas participant-based — viewer == from ? +delta : -delta — and
every transfer-touching reader skips converted operations via the backfill
marker, so a future backfill cannot double-count. The commit-time trigger
check and the now-unreachable client planner keep their frozen-path language
until the transfer machinery retires with ADR-0004; transfer rows are never
rewritten by this correction.

Revisit this ADR if the project adopts a general ledger, if reversal becomes a
variant of the commit lifecycle rather than a separate command, or if the
settlement operation interface is split into multiple independent domain
operation families.


### ADR-0004 alignment, 2026-09-06

The user-authorized rewrite of ADR-0004 now requires cancellation only with
full payment of a nonzero overall balance. Earlier references here to frozen
writes describe current implementation, not a permanent ban. References to
retiring transfer machinery are superseded by ADR-0004's operation contract.
The participant-based durable sign convention remains authoritative for
existing records and any reused representation. Partial payments preserve
opposing balances, naturally zero totals create no operation, and the
reverse command remains available for whole-settlement Delete.

## Amendment — 2026-12-09: scope transfers removed

Decision by the product owner, following ADR-0004. Scope transfers
(`settlement_scope_transfers`) are retired: production holds no transfer rows
and no settlement with a `backfilled_transfer_id`, and no client or database
path creates one. Everything above about transfer signs, transfer orientation,
and transfer-aware readers now describes history only. The participant-based
sign convention still governs `settlement_cancellations`.

Step 1 (`20261209140000_remove_scope_transfers.sql`) removes the transfer terms
and converted-transfer exclusions from every balance, settlement, and reversal
function, drops the transfer validation trigger, and makes the table read-only.
It keeps a compatibility layer for app versions up to v1.0.31: stub
`get_friend_scope_transfers` / `get_group_scope_transfers` that return no rows,
the `p_transfers` parameter on `commit_settlement_operation` (non-empty still
raises `SETTLEMENT_TRANSFERS_FROZEN`), `commit_zero_net_settlement_operation`
reduced to the same error, and the table's Realtime publication membership.

Step 2 (a later release, after older app versions age out) drops that layer,
the table, and `settlements.backfilled_transfer_id`.
