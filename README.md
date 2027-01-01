# Tramped

Trampoline and Double Mini share two gymnasts, a gym and a set of body shapes. Both browser games use Three.js. Trampoline for iPhone uses Metal and two-thumb controls.

**Play from the [split poster](design/home/README.md)** on a phone or computer. Run `npm ci`, `npm run build:site` and `npm run preview` from the repository root. Open [the home screen](http://127.0.0.1:5280/) and choose Trampoline or Double Mini. The arrow beside the Tramped logo returns to the poster.

Open **Settings → Gymnast** to choose **Male** (the original default) or **Female**. The poster and arena previews update right away. The browser remembers the choice for both games. Append `?athlete=female` or `?athlete=male` to a game or viewer URL to try that model without changing the saved preference.

**Play offline on desktop.** After `npm ci`, run `npm run offline` and open `web/offline/Tramped/Start.html` in a WebGL 2 browser. The [portable build](web/offline/build.mjs) starts on the women’s Pamplona 2025 leotard. Drag to turn the model, toggle **Detail** for the full outfit and choose a sport to play in that arena. Click **Tramped** in the game to return. Copy the whole `Tramped` folder to take both games with you. The start page and games share one script and need no server.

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

Open **Choose leotard** in Settings or the in-game arena picker. Pick a competition, then press **Use**. The women’s wardrobe follows the [women’s individual finals](web/arenas/README.md#womens-competition-leotards) and includes sleeveless and long-sleeved cuts. The men’s wardrobe follows the men’s finals. Switching gymnasts keeps the selected event and loads that gymnast’s outfit. Both games let you wear it in any venue. Choose **Tramped** to restore the training kit.

Jump in a championship arena to earn its badge. Open **Badges** in the picker to see your collection. Trampoline and Double Mini share the same collection in this browser.

Try [Birmingham 2011 with the women’s Sofia 2022 leotard](http://127.0.0.1:5280/?arena=birmingham-2011&athlete=female&leotard=sofia-2022) or [Guimarães 2024](http://127.0.0.1:5280/dmt/?arena=guimaraes-2024). Share the current URL to open that combination directly. See [arena and leotard references](web/arenas/README.md) and [download and memory measurements](web/arenas/size.md).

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
| ← or → | Hold to charge a flip, release on the bed (or within a short post-takeoff grace) |
| S, D, F | Hold tuck, pike or layout. Release to open |
| ↑ | Add a half twist. Close taps draw the arms in. Tuck and pike open to straight. |
| C | Open or close the Wide camera settings. |
| − or + | Zoom out or in. You can also scroll over the picture. Click the zoom value to reset to 1×. |
| R | Recenter after a miss |
| Esc | Pause, watch a demo, reduce GPU use or reassign keys |

Recenter starts the live skill tally again at 1. Pause shows all attempts in the session.

Taps on the bed queue turns for takeoff. Each airborne twist tap applies to the current jump. A turn already in progress counts toward the landing verdict. [Twist timing proof](proofs/twist.md)

Trampoline uses **Wide**. It starts 9.6 m back at a base height of 2.8 m with no side offset and 1× zoom. Open the camera and choose **Loop jumps** to try the same bounce hands-free. Drag the picture or use the sliders to reframe.

The dot marks the gymnast’s center of mass. **At edges** follows as the dot approaches a dashed line. Each margin is a percentage of the picture height measured from its edge. A 10% top margin puts the upper line one tenth of the way down. Wide starts at 15% top and −50% bottom. **Bottom margin** runs from −50% to 50%. At 0% the dot can reach the bottom edge, cropping the gymnast’s legs. At −10% the line sits a tenth of the picture height below the frame. **Always** follows throughout the bounce and ignores both margins.

**Height follow** moves the camera vertically. **Tilt follow** pivots it up or down. Wide starts at 50% height and 100% tilt, so a third of the movement comes from height and two thirds from tilt. Totals above 100% keep the same ratio and cap the movement at 100%. Lower totals let the gymnast travel farther across the picture. Even at 0% for both, the camera will catch the dot at the frame edge or at your chosen negative bottom margin.

The browser remembers your changes. **Copy settings** copies the active values for comparison. **Reset view** restores Wide and 1× zoom. Press **Esc** to close the panel. [Open with the camera panel shown](http://127.0.0.1:5280/?camera=1).

**Height run** demonstrates a series of linked jumps. The demo pauses your own session and returns to it afterwards.

The **Seat drop** demo shows an upright pike landing. Hold D into contact, then release it to return to feet. The athlete extends the wrists, turns both palms down beside the hips and points the fingers toward the toes. The hand contact follows the webbing visually without adding another jump impulse. [Play the demo](http://127.0.0.1:5280/?demo=seat) or [watch the close-up](design/renders/motion/seat.mp4).

### Bed rebound

Hold **Space** to watch the red cross after takeoff. The [unloaded bed](web/visuals/free-bed.md) vibrates about once every 130 ms of simulation time. The rebound starts where the gymnast pushed off and fades as they rise.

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

The iPhone build reads the same athlete and competition artwork as the web game from this checkout. On a Mac, install the root dependencies with `npm ci`, then run `cd mobile`, `npm ci` and `npm test`. For the standalone Release app, run `npm run ios:release` in `mobile/` with XcodeGen installed. The [iOS guide](mobile/README.md) covers Xcode signing, device installation, touch controls and performance checks.

## Athlete study

To inspect the [five new flight sculpts](design/renders/flight-shapes.png), run `npm run flight` and open the printed address. Drag to rotate all five together or click one to inspect it. These are [fixed poses](studies/tuck-portrait/README.md). The games still use the rigged athletes below.

Open the [athlete study](web/turntable.html) to inspect either faceless gymnast under fixed competition lights. Pick a pose and switch gymnasts or outfits while keeping the same angle and zoom. The viewer leaves your game selections alone. The export button saves the current 3D view as a PNG.

[Inspect the female gymnast](http://127.0.0.1:5280/turntable.html?athlete=female&pose=standing&angle=60) or [compare a seat drop](http://127.0.0.1:5280/turntable.html?pose=seat&angle=45) on the local server. Compare is available on the men’s model, matching the original pose paintings. Drag to orbit, press an arrow key to step one degree or hold Shift to step 45°. Drag vertically to tilt the model with Compare off, or to pan when zoomed in.

The [web and Metal athletes](web/cast/ORIGIN.md) are two different fits of Meta’s Momentum Human Rig. They have continuous, featureless heads and separate hair. The same dressed surfaces are used in the games and the viewer. [Reproduce the Blender Cycles stills and contact shading](scripts/athlete/cycles/README.md) to check the fit under studio or venue lighting.

### Earlier studies

![The playable gymnast in the practice gym](design/renders/in-flight.png)

[See a triple pike in Free Play](design/renders/motion/pike.mp4) · [Watch the 20-second preview](design/renders/showcase.mp4) · [Watch the same jumps before and after](design/renders/before-after.mp4) · [See all nine poses](design/renders/comparisons)

The [nine reference sheets](design/reference-turns/README.md) are original artwork with eight painted angles per pose. [Turntable videos](design/renders/turns) use one rig rotated through 360 distinct camera positions, one degree per frame. The [practice clips](design/renders/motion) use the Free Play engine and include a slower second camera. The [material notes](design/materials/README.md) explain how skin and fabric follow the moving athlete.

## Shape Studio

To report an animation glitch, play in the [contact preview](http://127.0.0.1:5276/contact.html) after running `npm run shapes`. Press **V** or choose **Pause → Review run**. Step with **← / →**, tap the spot that moved, and write a note. **Save review** downloads one JSONL file with the run and marked frames. [Try a sample landing](http://127.0.0.1:5276/contact.html?review=example) or [read the review controls](studies/shapes/README.md#review-a-free-play-run).

Try [Pike, Tuck, Straight and Twist in Free Play](http://127.0.0.1:5276/contact.html?demo=shapes) after launching `npm run shapes`. Release a flip arrow to start rotating. Hold **A** or the **Set** pad to turn slowly with the arms up. After 100 ms of game time, pull into **S** (tuck) or **D** (pike) for the same spin speed as a pull from **F** (layout). Going from Set into layout gives regular layout speed. Watch the [forward set](http://127.0.0.1:5276/contact.html?demo=set) straighten over 160 ms. A backward set keeps the arch. Each **↑** adds a half twist. [Watch a triff half in half out](http://127.0.0.1:5276/contact.html?demo=triff) or [tune the entry timing and angles](http://127.0.0.1:5276/shapes.html#entry/visible?sample=short&time=220&start=62&limit=25).

Run `npm ci` and `npm run shapes`, then open [Blind entry](http://127.0.0.1:5276/shapes.html#entry/blind) or [Visible entry](http://127.0.0.1:5276/shapes.html#entry/visible) at first contact. Follow the rebound from full compression to liftoff with [Forward exit](http://127.0.0.1:5276/shapes.html#exit/forward) or [Backward exit](http://127.0.0.1:5276/shapes.html#exit/backward).

[Forward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/forward) and [Backward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/backward) each have four trampoline takeoffs and twelve midair transitions from Free Play. Press **D** to switch entries or directions, **Space** to play and **← / →** to step one game tick at a time.

Use **Copy frame link** to discuss a particular position. Press **H** to hide the controls. [How the recordings and frame numbers work](studies/shapes/README.md)

## Develop

Use Node 24 or newer. The project uses Three.js and esbuild. The [measuring rig notes](pose/assets/SOURCES.md) cover the original MakeHuman geometry. See [desktop rendering](design/materials/desktop.md) for the visible meshes, materials, and lighting.

```sh
npm ci
npm test
npm run build
```

Free Play starts in `web/practice.js`. Double Mini starts in `web/dmt/game.js`. Each game's `build.mjs` bundles the game and assets into a standalone `index.html`. Free Play ships prebuilt. Run `npm run build` to generate both pages after cloning.

For the hosted site, `npm run build:site` splits the games and pose viewer into shared, content-hashed files under `dist/game/`. Each page starts fetching the selected gymnast and, for the games, the current room as soon as it reads the page header. The viewer fetches a lossless reference painting only when Compare is visible. The [size guide](web/arenas/size.md) explains which files count toward a cold visit. The standalone games still work offline.

Trampoline uses Wide, Double Mini uses Follow and the pose viewer opens in side view. Choose a competition venue to see the audience in the lower stands. The training gym stays empty. For lighter rendering, pause with **Esc** (**H** during a Double Mini replay) and turn on **Reduce GPU use**. This limits the picture to 60 fps and a 1280 × 720 pixel budget. Controls, physics and scoring keep their original timing.

The [desktop rendering notes](design/materials/desktop.md) link the competition footage, camera angles and frame-time checks. Both games use WebGPU at startup when available to calculate lighting for the gym and competition halls. WebGL 2 draws the action. Browsers without WebGPU can still play offline.

The games use the [shared math library](engine/README.md). The browser builds embed WebAssembly and the iPhone app compiles the same C++ directly. No compiler is needed for ordinary web builds. Run `npm run test:wasm` to exercise the browser engine or `npm run check:release` to compare both browser paths against the previous release in Git.

The browser and iOS trampoline games share the [landing and frame interpolation code](proofs/README.md). Run `npm run check:contact` to reproduce the original jitter and measure the correction. Add `-- --sweep` for the 600 release timings.

### Preview performance

Vercel previews and local builds on feature branches show a panel on the left of each game and the athlete viewer. The readings update twice a second during play.

| Reading | What it measures |
| --- | --- |
| FPS | Frames drawn per second. A resting game can stop drawing and show zero. |
| CPU | Average milliseconds spent updating the game and submitting a frame, including any stalls. |
| GPU | Average milliseconds for sampled drawing commands. A dash means no valid timing is available yet, or the browser lacks GPU timer queries. |

At 60 FPS a new picture is due every 16.7 ms. A GPU reading of 1.7 ms uses about 10% of that time. At 120 FPS the same work uses about 20% of the 8.3 ms interval. CPU and GPU work can overlap. Read each against the interval separately. System GPU utilization includes other apps and the browser compositor.

Add `?perf=0` to a preview URL to hide the panel for a recording. Run `TRAMPED_PREVIEW=0 npm run web` when refreshing the checked-in offline pages. A detached checkout can opt in with `TRAMPED_PREVIEW=1`. Production deployments and builds on `main` omit the panel. The [iOS pack](mobile/README.md#run) uses the same rules.

### Compare two builds

Build the site in each checkout. Set `BASELINE_ROOT` to the other checkout’s absolute path when running the following checks. They use Playwright and Chromium. Set `CHROMIUM_PATH` to select an installed browser.

- `npm run check:load -- --fallbacks` measures cold and repeat loads at 20 Mbps with 30 ms latency. It checks first frames for Home, both sports and the viewer, including games with WebAssembly blocked or missing.
- `npm run check:play -- --venues` compares frames, triangles and buffer uploads during play. It includes alternate leotards and zoom in Nanjing, Tokyo and St Petersburg. Add `--software` to either browser check to use SwiftShader for reproducible pixel comparisons.
- `npm run check:gpu -- 60 --skills` drives 16 seconds of Trampoline and 9 seconds of Double Mini with active controls. The pass ends before the idle result screen can skew the frame rate. Replace `60` with `120` for a 120 Hz target. Use an idle machine with hardware acceleration and WebGL 2 timer queries. Compare the same renderer, resolution and sample count. The report separates per-frame WebGL uploads (`bytes`) from typed array copies (`setBytes`).
- `npm run check:site` exercises phone and desktop navigation, preferences and both sports on the current build. `node scripts/check-arenas.mjs` checks all venues, kit changes and recovery after a failed room load.

### Authoring

Run `npm run studio` for the pose editor, `npm run transitions` for the frame editor, and `npm run web` to rebuild Free Play after saving changes. The [trampoline viewer](studies/trampoline/index.html) shows the spring assemblies and moving bed in isolation. Two offline comparison tests require a local recording archive and skip automatically on a clean checkout.

For the desktop athletes, follow the [Cycles build instructions](scripts/athlete/cycles/README.md) to refit a mesh or update visibility, then run `npm run web` and `npm run dmt`. The original study tools still use `npm run bake`. Offline exports also use playwright-core, its Chromium runtime, FFmpeg and ffprobe. Install the optional renderer with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run turns` for all poses or `npm run turns -- seat` for one. Run `node scripts/render-motion.mjs` for the in-game sequences. The full PNG sequences stay in `design/renders/frames/` on the local machine.

After exporting both sets of frames, run `node scripts/athlete/reel.mjs` to assemble the square preview. It alternates studio views with slow shots of the Free Play demos. Run `node scripts/athlete/compare-film.mjs` to render the side-by-side video directly from the rig and the original paintings. Each shot pauses for one second at the matching angle.

The earlier gym still uses the study rig and a separate camera framed to match the concept painting. Export it with `node scripts/render-study.mjs design/renders/practice hero`.

## Revisit the previous athlete

[Tag `athlete-v1`](https://github.com/monkhai/tramped/tree/athlete-v1) preserves the working game immediately before the fabric and muscle changes. Open the [previous model alongside the current one](design/materials/README.md#reproduce-the-comparisons) to compare the same movements in both builds.

## Restore the original High Bounce build

Tag `high-bounce-v1` preserves the playable game, its source, the signed-off poses and the athlete from before the visual pass. Open it alongside your current work without changing your working files.

```sh
git worktree add --detach ../tramped-high-bounce high-bounce-v1
```

Open `../tramped-high-bounce/studies/physics/index.html` and choose **Menu → Physics → Try High bounce with max stats** in that older build.
