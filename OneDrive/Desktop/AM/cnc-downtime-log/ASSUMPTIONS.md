# Assumptions

- The provided sample is the complete evaluation dataset: Unit-2, six cells, 24 machines, five demo PIN identities, v3 taxonomy, and listed feed stops.
- All timestamps with `+05:30` are instants in Asia/Kolkata. Shift work date refers to the local date on which the shift starts; Shift C therefore ends the next calendar day.
- Feed stop IDs are stable and unique. Feed events are imported/seeded, not edited by operators; corrections change reason annotations, not the source interval.
- A stop can have zero or more contiguous reason segments. Reports count only overlap with tagged segments as tagged downtime; unresolved conflicts remain untagged until a supervisor accepts a resolution.
- Open stops are measured up to current time and shown as provisional. Sign-off requires all open intervals to be identified as provisional; it does not freeze future feed duration.
- Demo PINs are intentionally weak and public in the brief. They exist only for local assessment and are not an acceptable production credential scheme.
- Offline capability means caching the static shell and queuing a minimal tag operation for later submission. No authentication, sign-off, or managerial report is promised offline.
- The brief does not provide v4 taxonomy contents. The system retains v3 and supports importing a separately supplied immutable version; it must not invent v4 codes.
- A supervisor correction after sign-off is permitted with a mandatory reason. The signed snapshot is retained unchanged; subsequent views show the baseline plus amendments/current state.
- A database hash and append-only application tables provide tamper evidence and traceability for this local demo, not protection from a hostile administrator who can replace the database and application.
- HTTPS is required for installable PWA features on deployed devices. Local evaluation may use localhost, which browsers treat as a secure context; remote LAN testing requires a trusted local certificate or HTTPS reverse proxy.