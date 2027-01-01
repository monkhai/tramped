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
TRAMPED_LOCAL_BOARD=1 PORT=5292 npm run preview
```

Open [localhost](http://localhost:5292/) and choose the trophy or start a routine from the gym. Omit `TRAMPED_LOCAL_BOARD` to preview the default with the leaderboard hidden. If the database is absent, the hosted games still have free play. The standalone HTML games do not open a leaderboard connection.

## Leaderboard visibility

The Tramped Vercel project uses a boolean flag named `leaderboard`. Keep it Off in Development, Preview, and Production until the feature is ready. The server uses the project's Vercel identity to evaluate it and defaults to Off if there is no value. Web and iOS read `GET /api/features`. Web checks on page load, and iOS checks on launch and when it comes to the foreground. The flag applies to both web boards and the iOS board. The server checks it independently on leaderboard requests and ranked admission.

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

`test:leaderboard` runs the server tests alone. They cover physics parity, invalid clock and control data, session ownership, replay checks, simultaneous nickname claims, cookie rotation and cross-event identity, dismissal, simultaneous publishing, expiry, revocation, moderation and platform isolation. `check:site` uses a known table to exercise desktop and touch layouts. `check:ranked` plays both games against a real local database, including a dropped publish response, a delayed retry, a cancelled start, one connection across a miss and retry, the Home exit and an unposted score dismissed before a reload. Run the live check without parallel CPU-heavy workloads.

## Scoring

These are Tramped game points. A score excludes execution judging. Store points as integer hundredths, with the earliest server finish time winning ties, then a stable tie break by entrant ID. Each board shows the ten highest results from active nickname holders. A browser profile or attested iOS installation has at most one best on each board.

| Event | Eligibility | Points |
| --- | --- | --- |
| Trampoline | Start fresh. Start a skill within eight bounces. Land ten consecutive skills and finish on feet. A miss or an empty bounce during the set ends it. | Ten center contacts, total airborne simulation seconds and difficulty. Repeated skills earn difficulty once. |
| Double Mini | Start from the runway. Land a skill on the mount and dismount and finish on the mat. | Each distinct skill’s difficulty plus landing zone A, B or C worth 10, 8 or 6 points. Deduct 0.30 per recovery step. |

[The shared rules](../web/ranked/rules.js) define the center bands along the modeled axis and the difficulty calculation. Both endpoints use the same board version and the same engine commit for the life of a run. Create new board IDs and bump `rulesVersion` when changing competitive physics or scoring.

Release zones use rules version 5. Run `npm run leaderboard:migrate` before deploying the new verifier. [Migration 009](migrations/009_release_zones.sql) copies posting permissions and review thresholds from the version 4 boards (which [Migration 008](migrations/008_physics_v2.sql) created for Physics v2). Earlier scores stay on their original boards. Each event uses the same physics as Free Play. A 5 ms simulation tick costs `5 / 0.732026` ms of wall time on Trampoline and `5 / 0.85` ms on Double Mini.

The [repetition judge](../web/ranked/repetition.js) follows the [2025–28 FIG Code of Points](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=14) for the elements Tramped simulates. A repeat occupies a slot and adds zero difficulty. Its contact and flight still count. The game has no separate compulsory no-repeat requirement. Double Mini is one independent pass, so the comparison covers its two skills. The next routine or pass starts fresh.

| What changes | When it earns separate credit |
| --- | --- |
| Body position | Tuck, pike and straddle jumps are distinct. For a salto with up to a half twist, the rotation must reach 270°. With a full twist or more it must exceed 450°. |
| Twist timing | A rotation of 630° or more can distinguish early and late twists. The engine samples total twist at somersault boundaries. A split needs a clear pause. An ambiguous split cannot earn another credit. |
| Pose during a salto | Use the least difficult sustained shape in the §21.4 judging window, with §13’s 135° joint boundaries. The game uses a 40 ms hold to filter transitions for both shapes and twist pauses. |

Trampoline uses the same difficulty function as Free Play. Tuck and pike open to straight for twists in both events. A fresh ranked attempt resets to the same starting conditions for every player.

## Admission and publishing

| Step | Boundary |
| --- | --- |
| Read | `GET /api/leaderboard?event=trampoline` or `?event=dmt` returns the public top ten. `GET /api/ios?event=trampoline` reads the separate native board. One query fetches scores, board availability and the winning runs’ landings. The UI keeps a snapshot for five seconds. Expanding a score makes no request. |
| Web start | Open `/api/ranked?event=trampoline` or `?event=dmt` once. The server checks the origin. A single SQL statement checks quotas and the board, creates or renews the guest session, retires any previous unposted score and creates a live attempt bound to the current build. The upgrade issues two host-only HttpOnly cookies for new guests and checks any previous nickname claim in the same statement. The server session expires 30 minutes after its last start. |
| Play | Each guest gets one open attempt. Allow 20 seconds before the first jump, then 80 seconds for Trampoline or 20 seconds for Double Mini. The server rejects illegal, oversized, out-of-order or excessive messages, implausible elapsed time and long gaps. Only the server saves the verdict. |
| Retry | After a verdict the server keeps the socket idle for up to 90 seconds. The client can reuse it for up to 85 seconds, shortened as the function approaches its deadline. One statement checks the original owner, quotas and board, retires the previous unposted score and starts a fresh attempt at tick zero. An expired socket needs a fresh connection. |
| Cancel | If the Web player cancels during the upgrade, the client ends that attempt on the same connection as soon as it is ready. An immediate restart waits for that release. Disconnecting ends an active run. |
| iOS | Apple App Attest remains mandatory for ranked play and posting. A first start uses four SQL statements across the challenge, proof consumption, installation and session reservation, and socket claim. On a healthy connection each retry signs a new single-use nonce. The verifier checks the signature using the key from the original claim. Postgres checks the key and advances the counter in the same statement as admission. The bearer session expires after ten minutes. |
| Reserved starts | Only iOS uses a 25-second single-use reservation, followed by `/api/ranked?run=…`. A claim must match the owner, platform, version and build. Only the owner can cancel an unused reservation. Current Web clients skip the HTTP reservation. |
| Finish | Only the live connection receives a random posting ticket. The server stores its hash. The game keeps the ticket in memory while the scorecard is open. An incomplete, disconnected or practice run gets no ticket. |
| Post | Choose a public nickname on the first post. Later scorecards show **Post as** with that name. The service checks the session, ticket, run and board. One transaction reserves the name, handles moderation and updates the best score. Retrying the same post returns its outcome. A different name cannot edit the post. |
| Leave | Closing the card discards the unposted result. Starting again invalidates a previous card even when the close request failed. Tickets expire after five minutes. There is no result lookup or login route. |

A valid real-time stream may still come from software. Engine validation establishes what happened in the game. It cannot establish that a human pressed every button. Keep private replay data out of public responses and logs.

## Guest nicknames

The first verified submission reserves a single name across events and platforms. The API normalizes the choice with NFKC, trims it and checks for 2–16 letters, numbers, underscores or dashes. A unique uppercase key in `nickname_claims` prevents two players from claiming the same name concurrently. The first spelling stays on display. A conflict returns 409 and leaves the ticket available to try another name while the scorecard is open.

The Web upgrade issues independent, random 32-byte secrets in `__Host-tramped` and `__Host-tramped-player`. Both start as session cookies with Secure, HttpOnly, SameSite=Strict and Path=/. Postgres keeps only SHA-256 hashes of these secrets. A successful submission, including one awaiting review, makes the player cookie persistent. A later upgrade recognizes the player even after the short session expires. The live socket can renew a run without another HTTP call. IP addresses contribute to rate limits only. The game does no browser fingerprinting.

iOS uses the App Attest installation ID. A name cannot move to a new browser, a different device or a reinstalled app. Someone sharing the same browser profile can use its name. There is no account recovery. Clearing cookies loses access. The game keeps no retrievable scorecards.

A ranked start or post renews a claim for 12 calendar months. The browser cookie lasts up to 366 days to cover a leap year. The database enforces the deadline. The `active_bests` view immediately excludes expired claims from ranks and record decisions. Cleanup or a new claim releases the name and removes the old board slots. A new claimant starts with no scores.

## What the leaderboard keeps

Each entry points to the run that earned that rank. The verifier saves the ordered landings in `runs.replay.landings` using the existing JSONB column. Each landing retains its raw flip and twist, direction, takeoff and contact surfaces, observed shape, twist shape, peak, facing and cumulative twist at each full somersault. The judge records its chosen shape, repeat flag and awarded difficulty separately. Trampoline adds contact position, center credit and flight ticks. Double Mini adds the leg, contact position and tilt, then the dismount zone, recovery steps, travel and spin.

The standings request uses the current game formatters to name each skill. Changing wording needs no database migration, score recomputation or replay of the original controls. The client gets an ordered list of `label`, `difficulty` in hundredths and `repeat`. Changing the scoring rules still requires separate board versions.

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

Run `npm run leaderboard:migrate` with the admin URL and API role for each database. Migrations are ordered and transactional. Run them on preview before production.

**Migration 006 clears pre-launch leaderboard data once.** It removes all existing scores, runs, sessions, version 1 boards and the retired account table. It keeps version 2 posting switches, review thresholds and App Attest installations. It installs nickname reservations and the active standings view. Apply it alongside the matching API. Later migration runs leave new posts intact.

Both Web boards start enabled. Native posting starts disabled. To test native posting, enable only `ios-trampoline-5` in an isolated test database and exercise a signed build on an App Attest-capable phone. Verify the production App Attest environment, team and bundle, rejection of reused challenges, and the scorecard → nickname → post → rank path before enabling the production board. Simulators can browse and exercise failure handling. Reinstalling the app creates a new installation key. The native Double Mini game remains locked.

The review queue holds identical controls across different entrants, exceptional totals (42.00 Trampoline, 14.00 Double Mini), and a new record on a board with at least five players. Longer control sequences are also compared with up to 32 recent matching recordings from other players. Near-identical timing is a reason to review a run. The same skills or same score alone are fine.

The operator should check the private recording on the recorded engine build before deciding. Approval makes the score public. Revocation restores the next eligible score for that nickname holder or removes the entry. No admin endpoint is exposed.

```sh
npm run leaderboard:review -- list
npm run leaderboard:review -- show <run-id>
npm run leaderboard:review -- approve <run-id>
npm run leaderboard:review -- revoke <run-id>
npm run leaderboard:review -- expire
```

Cleanup runs opportunistically when connections close and through the explicit `expire` command. It removes expired claims, challenges, sessions, counters, abandoned attempts and unposted scores. After 30 days it removes private control streams, replay length and the timing comparison key. Posted and reviewed runs retain the ordered landing observations, points, a duplicate-detection digest and moderation state. Run cleanup before backup or archival work if the service has been idle.
