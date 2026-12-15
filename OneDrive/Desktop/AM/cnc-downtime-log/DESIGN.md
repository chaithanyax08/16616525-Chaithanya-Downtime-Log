# CNC Shop-Floor Downtime Log: Design

## Goals and operating model

The first release is a single-plant, single-server application for Unit-2. Operators need a fast, touch-friendly way to propose a reason for a feed-generated stop, including when a cell tablet loses Wi-Fi. Supervisors need to correct those proposals, split and merge intervals, then attest to a shift. Managers need per-shift reason totals, tagging coverage, and a view of changes made after an attestation. Accuracy and traceability take precedence over silently choosing between conflicting tags.

The system has a React single-page PWA, an Express JSON API, and a local SQLite database. The API owns authorization, validation, time allocation, conflict detection, snapshots, and audit history. The browser caches only the static app shell for offline launch. Offline edits are a small IndexedDB outbox; PINs and session credentials are never put in persistent browser storage. The outbox is cleared after acknowledgement and on logout. The server remains the source of truth.

## Domain and time

Seed the six cells, 24 machines, five demo users, v3 reason taxonomy, and supplied feed events. A stop is a source event with an absolute `start`, nullable `end`, machine, and stable feed ID. A reason tag is a separate interval segment, allowing a single stop to be split among consecutive reasons without changing the source event. A merge creates a logical grouping of adjacent same-machine source events; it does not erase the feed records. All intervals are half-open `[start,end)`, stored as UTC instants, and displayed in Asia/Kolkata.

Shift A is 06:00–14:00, B is 14:00–22:00, and C is 22:00–06:00 the following day. Reports allocate each closed stop/tag interval by its actual overlap with each shift, rather than assigning the whole event to its start shift. Open stops contribute elapsed time through report time and are marked provisional. Coverage is tagged stop-minutes divided by total stop-minutes, with an explicit provisional indicator when open events are included. A stop with no accepted tag remains untagged; operators can submit a quick proposal without blocking the feed workflow.

## Tagging, conflicts, and taxonomy

Operators select reason and sub-reason, then submit. Required contextual fields are validated by the API: material part numbers match `PN-` plus five digits; the specified comments are at least ten characters; supervisor-only planned maintenance/no-production reasons are rejected for operators. A tag references an immutable taxonomy version and reason/sub-reason IDs, not a mutable display label.

Every client mutation carries a unique operation ID and the record version it observed. The server makes retries idempotent and rejects a stale competing edit with a conflict response containing the current record; it never uses last-write-wins. Offline edits stay visibly pending until accepted. If two operators tag one stop differently, neither silently overwrites the other: the second operation becomes a conflict for a supervisor to resolve, and both submissions remain in the audit trail. The initial interface uses a simple conflict/review status rather than trying to infer which reason is correct.

At reconnect, the server validates the submitted taxonomy version. It accepts tags against retained historical versions; if an obsolete code was retired or changed incompatibly, the item is held for review and the user is prompted to choose a current equivalent. Taxonomy releases are immutable and activated with an effective time. Unknown v4 changes are not guessed; v3 is seeded and the release mechanism supports loading a later version.

## Corrections, split/merge, and sign-off

Splitting replaces a tag's current interval representation with consecutive child segments whose durations sum exactly to the source interval. Merging adjacent feed events groups their source IDs into one logical event only when machine and adjacency match. These are server-validated atomic operations. A reason edit, split, merge, or tag resolution after sign-off requires a non-empty correction reason.

Sign-off is a supervisor action for a plant, local work date, and shift. In one database transaction the server builds a canonical report snapshot, stores its totals and content hash, and appends the sign-off audit event. Snapshots and audit rows are append-only (database triggers reject update/delete). A correction after sign-off creates a new amendment event containing actor, timestamp, reason, before/after values, and operation ID; the original snapshot and its hash remain unchanged. Current reports reflect accepted amendments and link back to the signed baseline. The hash detects accidental/tampering changes but is not a digital signature against a privileged database administrator; deployment key management and external immutable storage are future hardening.

## Security and offline boundaries

PIN login returns a short-lived bearer token held only in application memory; server-side role checks protect every write and manager report. Demo PINs are seeded for evaluation and must be replaced before real deployment. TLS is required at the deployment boundary; Vite's local development server is not production HTTPS. The service worker caches only versioned static assets and never API responses. The pending outbox contains operational reason data needed for offline work, which is a deliberate minimal exception to the zero-sensitive-data tablet goal; it stores no PIN/token, is scoped to the tablet app, is deleted after sync/logout, and should be disabled on shared unmanaged devices if local operational data is considered sensitive. Offline sign-off is not supported.

## Vertical-slice priorities

1. Seeded PIN roles, machines, feed stops, and versioned v3 reasons.
2. Machine/cell board, tagging, server validation, and offline queue/sync with visible conflicts.
3. Split/merge and shift-overlap reports including open-stop provisional totals.
4. Supervisor sign-off snapshot/hash and post-sign-off correction audit.
5. Manager report and audit views; installable PWA shell and documented HTTPS/offline test.

The app remains a single-plant deployment in this slice. Plant IDs are included in core records where practical, but multi-plant administration, external machine-feed ingestion, production-grade identity management, and cryptographic signatures are out of scope.