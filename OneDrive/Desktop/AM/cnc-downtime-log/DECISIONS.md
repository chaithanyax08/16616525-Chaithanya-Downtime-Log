# Decisions

## What works / What partly works / What I did not do

- **What works:** [Complete after implementation and verification.]
- **What partly works:** [Complete after implementation and verification.]
- **What I did not do:** [Complete after implementation and verification.]

## ADR-001: Keep feed stops separate from reason segments

- **Decision:** Preserve imported machine stops and annotate them with interval-based reason segments.
- **Alternatives:** Mutate the feed stop when splitting; store one reason per stop.
- **Why:** Preserves source facts, supports split reasons, and makes feed reconciliation possible.
- **Revisit if:** The real feed defines a different event identity or correction contract.

## ADR-002: Reject stale concurrent edits

- **Decision:** Use client operation IDs and record versions; make retries idempotent and stale writes explicit conflicts.
- **Alternatives:** Last-write-wins; merge competing tags automatically.
- **Why:** Shared tablets and offline queues make silent overwrite unsafe, while reason correctness cannot be inferred.
- **Revisit if:** Operators and supervisors define an authoritative conflict-resolution policy.

## ADR-003: Report shift overlap, not event start shift

- **Decision:** Split elapsed time across shift boundaries by interval overlap in Asia/Kolkata.
- **Alternatives:** Attribute all duration to start shift or end shift.
- **Why:** Prevents cross-shift events from distorting downtime totals and tagging coverage.
- **Revisit if:** Plant accounting specifies a different allocation convention.

## ADR-004: Snapshot sign-off; append amendments

- **Decision:** Store an immutable canonical snapshot and hash at sign-off; corrections require a reason and create append-only audit events.
- **Alternatives:** Lock forever after sign-off; overwrite snapshot and preserve a mutable history table.
- **Why:** Balances supervisor correction with auditor visibility of the original attestation.
- **Revisit if:** The audit regime requires external signatures, WORM storage, or a formal approval workflow.

## ADR-005: Pin tags to immutable taxonomy versions

- **Decision:** Store taxonomy version and stable reason/sub-reason IDs on each tag.
- **Alternatives:** Store labels only; reinterpret historic tags against the latest taxonomy.
- **Why:** A renamed or removed label must not rewrite historical meaning; unknown v4 changes cannot be guessed.
- **Revisit if:** The plant publishes a formal code-mapping and effective-date policy.

## ADR-006: Minimize offline tablet persistence

- **Decision:** Cache only the app shell and keep pending operations in a small IndexedDB outbox; never persist credentials.
- **Alternatives:** Disable offline tagging; persist a full local replica.
- **Why:** Supports poor Wi-Fi while minimizing data on wiped/shared devices.
- **Revisit if:** Plant policy classifies even queued downtime reasons as prohibited local data.

## Where the AI was wrong and how I caught it

- [Record concrete AI suggestions that were rejected or corrected, the evidence/check used, and the final decision. Do not invent examples.]