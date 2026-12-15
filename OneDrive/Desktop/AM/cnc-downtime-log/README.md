# CNC Shop-Floor Downtime Log

Local-first downtime tagging for the Unit-2 sample plant. Built with React, Tailwind CSS, Node.js, Express, and SQLite.

## Requirements

- Node.js 20 or newer and npm.
- HTTPS for installation and service-worker access from other devices. `http://localhost` is allowed by browsers for local evaluation.

## Run locally

```powershell
npm install
npm run dev
```

Open the URL printed by Vite (normally `http://localhost:5173`). The API runs on port `8080`; Vite proxies `/api` to it. The SQLite database is created and seeded on first API start under `server/data/`.

For a production-style local run:

```powershell
npm run build
npm start
```

This serves the built PWA and API from port `8080`. For LAN/production use, place an HTTPS reverse proxy with a trusted certificate in front of the server and set `APP_ORIGIN` to the public HTTPS origin.

## Demo PINs

| Person | Role | PIN |
| --- | --- | --- |
| Ravi | Operator | `1111` |
| Meena | Operator | `2222` |
| Karthik | Operator | `3333` |
| Anitha | Supervisor | `4444` |
| Suresh | Manager | `5555` |

These are assessment-only credentials. Do not use them in a real plant.

## Offline test

1. Start the app online, sign in, and open the C2 board. Install the PWA from the browser menu if testing on Android; otherwise the service worker caches the app shell after the first visit.
2. Open browser developer tools, enable Network > Offline (or disconnect the test device from Wi-Fi). Do not clear site data.
3. Tag a seeded C2 stop. The UI should show the operation as pending; credentials are not persisted for offline use.
4. Restore the network. The outbox retries automatically; confirm the pending indicator clears and the tag appears after refresh.
5. To exercise a conflict, submit a tag for the same stop from two clients based on the same record version while one is offline. The stale submission should be surfaced for review, not silently overwrite the accepted tag.

The browser outbox contains only the minimum pending operational change needed to sync. It is cleared after server acknowledgement and on logout. Do not test with real sensitive production details on a shared tablet.

## Major workflows

- Operators can select a machine stop, choose a v3 reason/sub-reason, and submit a tag. Conditional comments and part numbers are validated.
- Supervisors can correct tags, split a tagged interval into consecutive segments, merge adjacent same-machine feed stops, and sign off a plant date/shift.
- Managers can review shift totals, tagged coverage, largest downtime reasons, and the signed baseline/audit trail.
- Reports use Asia/Kolkata shift boundaries and prorate event duration across boundaries. Open stops are provisional.

## Tests and data

```powershell
npm test
```

The server seeds the assessment's 24 machines, six cells, users, v3 taxonomy, and sample stops on a fresh database. To reset demo data, stop the server and delete `server/data/downtime.sqlite`; the next start recreates it. Never delete a database containing production data.

## Design and operational caveats

See [DESIGN.md](DESIGN.md), [ASSUMPTIONS.md](ASSUMPTIONS.md), [DECISIONS.md](DECISIONS.md), and [PROMPTS.md](PROMPTS.md). This is an evaluation vertical slice: PINs are demo-only, sign-off hashes are tamper-evident rather than administrator-proof digital signatures, and v4 taxonomy contents must be supplied rather than inferred.