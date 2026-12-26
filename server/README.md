# Verified leaderboards

The hosted game predicts motion for display. A Node function advances a second copy of the game using the checked-in WebAssembly engine. A player can post only the score that copy computes. The service has no file import, client score, position, landing or platform override.

## Run locally

Use Node 24 or newer, npm, and PostgreSQL 16 or newer. Keep the owner connection out of the app. For a disposable local database owned by your OS user, run the following from the repository root.

```sh
npm ci
createdb tramped_local
export LEADERBOARD_DATABASE_URL=postgresql://localhost/tramped_local
LEADERBOARD_ADMIN_URL="$LEADERBOARD_DATABASE_URL" npm run leaderboard:migrate
npm run build:site
PORT=5292 npm run preview
```

Open [localhost](http://localhost:5292/) and choose the trophy or start a routine from the gym. If the database is absent, the hosted games still have free play. The standalone HTML games do not open a leaderboard connection.

## Verify the change

Use a different disposable database with schema creation privileges. Each database test creates and drops its own schema. The test client never defaults to a deployed connection. The browser checks use Playwright Core and Chromium from the paths in `PLAYWRIGHT_PATH` and `CHROMIUM_PATH`, or an installed Playwright Core and its matching browser.

```sh
createdb tramped_tests
export LEADERBOARD_TEST_URL=postgresql://localhost/tramped_tests
npm test
npm run test:wasm
npm run build:site
npm run check:site
npm run check:ranked
```

`test:leaderboard` runs the server tests alone. They cover physics parity, invalid clock and control data, session ownership, replay checks, independent guests with the same name, dismissal, simultaneous publishing, expiry, revocation, moderation and platform isolation. `check:site` uses a known table to exercise desktop and touch layouts. `check:ranked` plays both games against a real local database, including a dropped publish response a delayed retry, a cancelled start, one connection across a miss and retry, the Home exit and an unposted score dismissed before a reload. Run the live check without parallel CPU-heavy workloads.

## Scoring

These are Tramped game points. A score excludes execution judging. Store points as integer hundredths, with the earliest server finish time winning ties, then a stable tie break by entrant ID. Each board shows the ten highest results, with one best per Web play session or iOS installation. A fresh browser session can create a new entry. Public nicknames can repeat and confer no ownership.

| Event | Eligibility | Points |
| --- | --- | --- |
| Trampoline | Start fresh. Start a skill within eight bounces. Land ten consecutive skills and finish on feet. A miss or an empty bounce during the set ends it. | Ten center contacts, total airborne simulation seconds and difficulty. Repeated skills earn difficulty once. |
| Double Mini | Start from the runway. Land a skill on the mount and dismount and finish on the mat. | Each distinct skill’s difficulty plus landing zone A, B or C worth 10, 8 or 6 points. Deduct 0.30 per recovery step. |

[The shared rules](../web/ranked/rules.js) define the center bands along the modeled axis and the difficulty calculation. Both endpoints use the same board version and the same engine commit for the life of a run. Create new board IDs and bump `rulesVersion` when changing competitive physics or scoring.

The [repetition judge](../web/ranked/repetition.js) follows the [2025–28 FIG Code of Points](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=14) for the elements Tramped simulates. A repeat occupies a slot and adds zero difficulty. Its contact and flight still count. The game has no separate compulsory no-repeat requirement. Double Mini is one independent pass, so the comparison covers its two skills. The next routine or pass starts fresh.

| What changes | When it earns separate credit |
| --- | --- |
| Body position | Tuck, pike and straddle jumps are distinct. For a salto with up to a half twist, the rotation must reach 270°. With a full twist or more it must exceed 450°. |
| Twist timing | A rotation of 630° or more can distinguish early and late twists. The engine samples total twist at somersault boundaries. A split needs a clear pause. An ambiguous split cannot earn another credit. |
| Pose during a salto | Use the least difficult sustained shape in the §21.4 judging window, with §13’s 135° joint boundaries. The game uses a 40 ms hold to filter transitions for both shapes and twist pauses. |

Trampoline uses the same difficulty function as Free Play. Its dedicated puck key is available only in Free Play. Double Mini retains its twisting tuck position. A fresh ranked attempt resets to the same starting conditions for every player.

## Admission and publishing

| Step | Boundary |
| --- | --- |
| Read | `GET /api/leaderboard?event=trampoline` or `?event=dmt` returns the public top ten. `GET /api/ios?event=trampoline` reads the separate native board. One query fetches scores and board availability. HTTP responses use `no-store`. The UI can reuse a recent board in memory for five seconds. |
| Start | On first entry, Web `POST /api/leaderboard` with action `begin` accepts only an event. A host-only HttpOnly cookie lasts for the browser session. Its server record expires 30 minutes after the latest start. Each guest can have one open attempt. A reservation expires after 25 seconds and binds a single-use ID to the session and server build. |
| Play | `/api/ranked` upgrades to a WebSocket after checking ownership and board. A live attempt allows 20 seconds before the first jump, then 80 seconds for Trampoline or 20 seconds for Double Mini. The server rejects illegal, oversized, out-of-order or excessive messages, implausible elapsed time and long gaps. Only the server saves the verdict. |
| Retry | After a verdict the server keeps the socket idle for up to 90 seconds. The client can reuse it for up to 85 seconds, shortened as the function approaches its deadline. A retry uses the original connection's event, board, build and owner. One atomic Web query checks the session, quotas and board, retires the last unposted result and creates a new live attempt at tick zero. An expired or closed socket needs a fresh reservation. |
| Cancel | Only the original session can release an unclaimed reservation. Ending a live attempt records an incomplete result and keeps a healthy connection available during a short return to Free Play. Disconnecting ends a live run. |
| iOS | A supported iPhone proves the app installation using App Attest at start and posting. The app can reuse its connection and ten-minute bearer token. Every retry requires a new signed, single-use challenge. |
| Finish | Only the live connection receives a random posting ticket. The server stores its hash. The game keeps the ticket in memory while the scorecard is open. An incomplete, disconnected or practice run gets no ticket. |
| Post | Choose a public nickname for this score and press **Post score**. The service checks the session, ticket, run and board. One transaction handles moderation and the best score. Retrying the same post returns its outcome. A different name cannot edit the post. |
| Leave | Closing the card discards the unposted result. Starting again invalidates a previous card even when the close request failed. Tickets expire after five minutes. There is no result lookup or login route. |

A valid real-time stream may still come from software. Engine validation establishes what happened in the game. It cannot establish that a human pressed every button. Keep private replay data out of public responses and logs.

## Measuring latency

Use the `leaderboard` entry in the HTTP `Server-Timing` header to compare time spent in the handler with the browser's total request time. This includes database waits. Measure a warm retry from the outgoing retry frame to the server's ready frame, then check when the first playable frame appears. Measure a cold game load separately because it also downloads assets and creates the 3D scene.

The live function shares up to four database connections per instance and keeps idle ones for 45 seconds to cover a typical routine. It releases the client back to the pool after each query. The separate HTTP functions keep their five-second idle timeout. A WebSocket can outlive a pooled database connection.

## Deploy and operate

Use Vercel Node functions with Fluid compute and a WebSocket-capable runtime. `vercel.json` includes the WASM and transition clips and sets the function lifetime above the game window. Use an isolated Neon database and login for each environment. Never point a preview at production. Give the runtime login `CONNECT` only to its own database, revoke public schema creation rights and keep the owner password out of Vercel functions.

| Setting | Scope |
| --- | --- |
| `LEADERBOARD_DATABASE_URL` | Pooled URL for the restricted app role. Supply as a secret to each appropriate Vercel environment. |
| `LEADERBOARD_ADMIN_URL` | Direct owner URL for local migrations and operator commands only. |
| `LEADERBOARD_API_ROLE` | Existing restricted login to grant runtime table privileges during migration. |
| `LEADERBOARD_PAUSED=1` | Global read-only mode after deployment. For immediate control, toggle `boards.enabled` with the owner role. |

Run `npm run leaderboard:migrate` with the admin URL and API role for each database. Migrations are ordered and transactional. Migration 004 preserves public scores and App Attest keys, invalidates legacy sessions and removes the API role’s access to the legacy players table. Deploy it with the guest API. Earlier servers depend on the old schema.

Migration 005 creates separate version 2 boards for the updated repetition rules. It copies each board’s posting switch and review threshold. Existing standings remain on version 1. Apply it before deploying the new server. Both Web boards start enabled. Native posting starts disabled. To test native posting, enable only `ios-trampoline-2` in an isolated test database and exercise a signed build on an App Attest-capable phone. Verify the production App Attest environment, team and bundle, rejection of reused challenges, and the scorecard → nickname → post → rank path before enabling the production board. Simulators can browse and exercise failure handling. Reinstalling the app creates a new installation key. The native Double Mini game remains locked.

The review queue holds identical controls across separate sessions or installations, exceptional totals (42.00 Trampoline, 14.00 Double Mini), and a new record on a board with at least five players. Longer control sequences are also compared with up to 32 recent matching recordings from other players. Near-identical timing is a reason to review a run. The same skills or same score alone are fine.

The operator should check the private recording on the recorded engine build before deciding. Approval makes the score public. Revocation restores the next eligible score for that session or installation or removes the entry. No admin endpoint is exposed.

```sh
npm run leaderboard:review -- list
npm run leaderboard:review -- show <run-id>
npm run leaderboard:review -- approve <run-id>
npm run leaderboard:review -- revoke <run-id>
npm run leaderboard:review -- expire
```

Cleanup runs opportunistically during starts and through the explicit `expire` command. It removes expired challenges, sessions, counters, abandoned attempts and unposted scores, and clears replay payloads after 30 days. A duplicate-detection digest, points and moderation state remain on posted or reviewed runs. Run cleanup before backup or archival work if the service has been idle.
