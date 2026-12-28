# Tramped

Trampoline and Double Mini share two gymnasts, a gym and a set of body shapes. Both browser games use Three.js. Trampoline for iPhone uses Metal and two-thumb controls.

**Play from the [split poster](design/home/README.md)** on a phone or computer. Run `npm ci`, `npm run build:site` and `npm run preview` from the repository root. Open [the home screen](http://127.0.0.1:5280/) and choose Trampoline or Double Mini. The arrow beside the Tramped logo returns to the poster.

Open **Settings → Gymnast** to choose **Male** (the original default) or **Female**. The poster and arena previews update right away. The browser remembers the choice for both games. Append `?athlete=female` or `?athlete=male` to a game or viewer URL to try that model without changing the saved preference.

## Leaderboards

Open the trophy on Home to browse Web standings, or start in the gym. Choose **Start routine** on Trampoline and link ten skills, or **Start pass** on Double Mini and land a mount and a dismount. After your first verified finish, enter a public nickname and choose **Post score**. You can also just keep playing. Closing the card discards the chance to post it. Practice stays available offline.

The first post reserves your name across both games. On the same browser, future scorecards offer **Post as** with your name. Each board shows one personal best. A new ranked attempt renews the reservation for 12 months. Clearing cookies or changing browsers loses access to your name. There is no login or recovery screen.

See [leaderboard setup, scoring and moderation](server/README.md) for local Postgres, Neon, deployment and tests. The iPhone app has a separate board with native posting gated on device validation.

## Standalone games

| Game | First thing to try | Start here |
| --- | --- | --- |
| [Trampoline · Web](#play-high-bounce) | Hold Space to build height, then link a flip into the next bounce. | Open `web/index.html` |
| [Double Mini · DMT](web/dmt/README.md) | Time the hurdle, then dismount from the flat bed. | `npm run dmt` → `web/dmt/index.html` |
| [Trampoline · iOS](mobile/README.md) | Change shape with the left thumb and set rotation with the right. | [Build TrampedMetal](#trampoline-for-iphone) |

For the two web games, run `npm ci`, `npm run build` and `npm run play` from the repository root. Open [Trampoline](http://127.0.0.1:5280/) or [Double Mini](http://127.0.0.1:5280/dmt/). Each built game also opens offline.

## Championship arenas

On the split poster, open **Settings → Choose arena**. Swipe or use the arrows to preview 12 World Championships, eight European Championships and the training gym. Choose **Use** to take the venue into either game. You can also switch arenas from the game header. The picker pauses play and lets you change disciplines.

Open **Choose leotard** in Settings or the in-game arena picker. Pick a men's individual trampoline champion's design, then press **Use**. Any design works in any venue and in either game. Choose **Tramped** to return to the original kit.

Jump in a championship arena to earn its badge. Open **Badges** in the picker to see your collection. Trampoline and Double Mini share the same collection in this browser.

Try [Birmingham 2011 with the Sofia 2022 leotard](http://127.0.0.1:5280/?arena=birmingham-2011&leotard=sofia-2022) or [Guimarães 2024](http://127.0.0.1:5280/dmt/?arena=guimaraes-2024). Share the current URL to open that combination directly. See [arena and leotard references](web/arenas/README.md) and [download and memory measurements](web/arenas/size.md).

## Play High Bounce

Open [the standalone game](web/index.html) in a WebGL 2 browser. Free Play uses **High Bounce** with jump, flip and twist power fixed at **100%**. The bundled HTML includes the game assets and works offline.

To share a Free Play run, press **Esc** or tap **Pause** and choose **Download JSONL**. You can also download after a miss or when time runs out. Save before retrying or recentering. The file includes game controls, takeoffs, landings and the final state. [Replay the inputs](web/run-log.js) on the same build to inspect any 5 ms tick.

To start a local server, run the following command from the repository root.

```sh
npm run play
```

[Open High Bounce](http://127.0.0.1:5280/)

| Key | Action |
| --- | --- |
| Space | Hold through contact to build height |
| ← or → | Hold to charge a flip, release on the bed or as you rise |
| S, D, F | Hold tuck, pike or layout. Release to open |
| ↑ or Shift + ↑ | Add a half twist or use Shift to add a quarter twist. Close taps draw the arms in. Tuck and pike open to straight. |
| C | Cycle cameras |
| R | Recenter after a miss |
| Esc | Pause, watch a demo or reassign keys |

Recenter starts the live skill tally again at 1. Pause shows all attempts in the session.

Taps on the bed queue turns for takeoff. Each airborne twist tap applies to the current jump. A turn already in progress counts toward the landing verdict. [Twist timing proof](proofs/twist.md)

**Height run** demonstrates a series of linked jumps. The demo pauses your own session and returns to it afterwards.

The **Seat drop** demo shows an upright pike landing. Hold D into contact, then release it to return to feet. The athlete extends the wrists, turns both palms down beside the hips and points the fingers toward the toes. The hand contact follows the webbing visually without adding another jump impulse. [Play the demo](http://127.0.0.1:5280/?demo=seat) or [watch the close-up](design/renders/motion/seat.mp4).

### Twists and opening

Trampoline uses the same [flight controller](web/twist-flight.js) in Free Play, ranked routines and the iPhone game. Older links with tuning parameters open the regular game.

- A faster flip at the start of the first layout twist leaves less time for turns. Each successive full twist takes another 10 ms. At full height a straight triple can finish four twists, while a slower single or double can fit five.
- Linked taps less than 175 ms apart pull the arms in. A fresh wrap from layout briefly adds 6% to flip speed. Several taps in one wrap share the same boost.
- Hold **F** and add **D** or **S** to fold. Tap **↑** while folded to twist. Release the fold while holding **F** to return to layout. If you release **F** while twisting, the flip continues through the last twist. Once the body opens, it keeps 20% of its flip speed, just like a flip without a twist.

### Rotation lab

[Compare two movements](http://127.0.0.1:5280/rotation.html) after `npm run build:site` and `npm run preview`. To use it offline, run `npm run rotation` and open `dist/rotation.html`. This separate study leaves the playable games, their HUD and saved runs unchanged.

Start with **Twist**, pin B as A, then shorten B’s middle hold by 50 ms. Scrub past the return to pike. Compare flip speed, accumulated rotation and tilt at the same time. [Methods, reference footage and reproducible runs](studies/rotation/README.md).

## Double Mini

Run `npm run dmt` after installing dependencies, then open `web/dmt/index.html` in a WebGL 2 browser. Tap **Run**, then tap **Jump** on the green runway stripe. Pressing Space twice works too. [Double Mini practice](web/dmt/README.md) covers the flat bed and replays. The [iPhone review build](mobile/dmt/README.md) adds two-thumb controls and a double pike example.

Double Mini uses the same twist and opening rules with its own takeoff strength, automatic rebound and a 0.85× clock. [Watch the Rudy out into a quad tuck](http://127.0.0.1:5280/dmt/?routine=rudy&watch=1) with `npm run play`.

## Trampoline for iPhone

Use a full Git clone so the mobile build can read its pinned athlete artwork. On a Mac, install the root dependencies with `npm ci`, then run `cd mobile`, `npm ci` and `npm test`. The [iOS guide](mobile/README.md) covers Xcode signing, device installation, touch controls and performance checks.

## Athlete study

[Inspect the female gymnast](http://127.0.0.1:5280/turntable.html?athlete=female&pose=standing&angle=60) in the same poses. This view starts with Compare off because the paintings depict the original male gymnast.

![The playable gymnast in the practice gym](design/renders/in-flight.png)

[See a triple pike in Free Play](design/renders/motion/pike.mp4) · [Watch the 20-second preview](design/renders/showcase.mp4) · [Watch the same jumps before and after](design/renders/before-after.mp4) · [See all nine poses](design/renders/comparisons)

Open the [standalone viewer](web/turntable.html) or [compare the seat drop locally](http://127.0.0.1:5280/turntable.html?pose=seat&angle=45). Drag to orbit and use the arrow keys to step a degree. Shift with an arrow moves 45°. Toggle Compare to see the model alone and drag vertically to tilt. When zoomed, drag up or down to inspect details.

The [nine reference sheets](design/reference-turns/README.md) are original artwork with eight painted angles per pose. [Turntable videos](design/renders/turns) use one rig rotated through 360 distinct camera positions, one degree per frame. The [practice clips](design/renders/motion) use the Free Play engine and include a slower second camera. The [material notes](design/materials/README.md) explain how skin and fabric follow the moving athlete.

## Develop

Use Node 24 or newer. The project uses Three.js and esbuild. The [asset notes](pose/assets/SOURCES.md) credit the MakeHuman base mesh and describe the fitting process.

```sh
npm ci
npm test
npm run build
```

Free Play starts in `web/practice.js`. Double Mini starts in `web/dmt/game.js`. Each game's `build.mjs` bundles the game and assets into a standalone `index.html`. Free Play ships prebuilt. Run `npm run build` to generate both pages after cloning.

For the hosted site, `npm run build:site` splits the two games into shared, content-hashed files under `dist/game/`. The browser loads the selected gymnast's artwork first and can reuse the renderer and assets when switching events. The standalone pages still work offline.

The games use the [shared math library](engine/README.md). The browser builds embed WebAssembly and the iPhone app compiles the same C++ directly. No compiler is needed for ordinary web builds. Run `npm run test:wasm` to exercise the browser engine or `npm run check:release` to compare both browser paths against the previous release in Git.

The browser and iOS trampoline games share the [landing and frame interpolation code](proofs/README.md). Run `npm run check:contact` to reproduce the original jitter and measure the correction. Add `-- --sweep` for the 600 release timings.

Run `npm run studio` for the pose editor, `npm run transitions` for the frame editor, and `npm run web` to rebuild Free Play after saving changes. The [trampoline viewer](studies/trampoline/index.html) shows the spring assemblies and moving bed in isolation. Two offline comparison tests require a local recording archive and skip automatically on a clean checkout.

Run `npm run bake` to refresh the athlete surface data after changing a study or mesh. Then run `npm run web`. Offline exports also use playwright-core, its Chromium runtime, FFmpeg and ffprobe. Install the optional renderer with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run turns` for all poses or `npm run turns -- seat` for one. Run `node scripts/render-motion.mjs` for the in-game sequences. The full PNG sequences stay in `design/renders/frames/` on the local machine.

After exporting both sets of frames, run `node scripts/athlete/reel.mjs` to assemble the square preview. It alternates studio views with slow shots of the Free Play demos. Run `node scripts/athlete/compare-film.mjs` to render the side-by-side video directly from the rig and the original paintings. Each shot pauses for one second at the matching angle.

The gym still above uses the same rig and a separate camera framed to match the concept painting. Export it with `node scripts/render-study.mjs design/renders/practice hero`.

## Revisit the previous athlete

[Tag `athlete-v1`](https://github.com/monkhai/tramped/tree/athlete-v1) preserves the working game immediately before the fabric and muscle changes. Open the [previous model alongside the current one](design/materials/README.md#reproduce-the-comparisons) to compare the same movements in both builds.

## Restore the original High Bounce build

Tag `high-bounce-v1` preserves the playable game, its source, the signed-off poses and the athlete from before the visual pass. Open it alongside your current work without changing your working files.

```sh
git worktree add --detach ../tramped-high-bounce high-bounce-v1
```

Open `../tramped-high-bounce/studies/physics/index.html` and choose **Menu → Physics → Try High bounce with max stats** in that older build.
