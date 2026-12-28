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

To start a local server, run the following command from the repository root.

```sh
npm run play
```

[Open High Bounce](http://127.0.0.1:5280/)

| Key | Action |
| --- | --- |
| Space | Hold through contact to build height |
| ← or → | Hold to charge a flip, release on the bed or as you rise |
| A, S, D, F | Hold puck (Free Play only), tuck, pike or layout. Release to open |
| ↑ or Shift + ↑ | Add a half twist or use Shift to add a quarter twist. Rapid taps spin faster and draw the arms in. Tuck and pike open to straight. In Free Play, hold A to twist in puck and release A to straighten. |
| C | Cycle cameras. From Side, press four times for the fixed wide shot, then once more for Front. |
| − or + | Zoom out or in. You can also scroll over the picture. Click the zoom value to reset to 1×. |
| R | Recenter after a miss |
| Esc | Pause, watch a demo, reduce GPU use or reassign keys |

Recenter starts the live skill tally again at 1. Pause shows all attempts in the session.

Each airborne twist tap applies to the current jump. A turn already in progress counts toward the landing verdict. [Twist timing proof](proofs/twist.md)

**Height run** demonstrates a series of linked jumps. **Menu → Triple tuck** shows a charged back flip with a timed opening. The demo pauses your own session and returns to it afterwards.

**Menu → Seat drop** shows an upright pike landing. Hold D into contact, then release it to return to feet. The athlete extends the wrists, turns both palms down beside the hips and points the fingers toward the toes. The hand contact follows the webbing visually without adding another jump impulse. [Play the demo](http://127.0.0.1:5280/?demo=seat) or [watch the close-up](design/renders/motion/seat.mp4).

### Bounce lab

[Try Timing](http://127.0.0.1:5280/?lab=1&model=timing) with `npm run play`, or open `/trampoline.html?lab=1&model=timing` on the hosted site. **Auto jump** keeps the bed powered. Switch models during play to try a change at the next takeoff. Press **R** to compare from the same starting height.

- **Original** uses regular High Bounce.
- **Timing** uses High Bounce rotation with power from height, arrow release and carry from the last landing. Starting a twist as you enter a shape counts as one movement. Holding the shape for another 200 ms gradually restores the full effect of two separate movements.
- **Tuned** keeps the lab’s adjustable layout, pike, tuck and fold speeds. Links with just `lab=1` still use this model.

The shaded band shows the full-power window around the bottom of your last flip’s bed contact. The dot marks when you released the arrow. Negative times are early. Carry depends on your landing and the direction of the next flip. After a half-out, the same arrow continues rotation even though front and back swap. **Fold speed** changes how quickly you close. **Pike** and **Tuck** set the rotation rates at full closure relative to layout.

In **Timing**, **Last twist** shows the start of rotation after takeoff, preparation time and cruising speed in turns per game second. A fresh twist takes 100 ms to prepare. Linked taps extend the same wrap, and starting another twist while the arms reopen can shorten preparation. At the same launch speed, release timing and body position, a later tap leaves less airtime at the same cruising speed. Puck turns at 86% of the straight rate.

**Copy link** shares the selected model and remembers all eight sliders for switching back to Tuned. **Save run** downloads inputs, takeoffs, settings and landings as JSONL from the last reset. Each Timing twist records one start per continuous wrap. Row timestamps use 5 ms simulation ticks. Save before retrying a miss.

### Straight rotation

[Compare straight flips](http://127.0.0.1:5280/?lab=straight) with `npm run play`, or open `/trampoline.html?lab=straight` on the hosted site. Try a short arrow hold and press **F** (Layout) as you release it. The two bars compare flip speed at the same layout entry. Switch between **Original** and **Trial** before takeoff to feel the difference.

- **Full boost at** sets how much arrow charge earns the entire layout boost. At the default 60%, a 30% charge earns half. Set it to 0% for the original fixed boost.
- **Full speed** adjusts the first full-charge layout relative to Free Play. Leave it at 100% to isolate the charge change.

**Save run** includes both speeds in each trial `layout` row, in degrees per game second. Direct pikes, tucks, takeoff and twist use Free Play physics.

Run `node studies/rotation/straight.mjs` to repeat the [input comparisons](studies/rotation/straight.mjs). The charge table samples the same low point on bounce two, then reads flip speed 95 ms after toe-off. The quad pike ½ out comparison uses bounce 25, nine layout-to-pike timings (95–135 ms) and 25 half-out timings (1,800–1,920 ms). It counts feet-first quads with a complete half twist within that timing range.

### Straight twists

[Try straight twists](http://127.0.0.1:5280/?lab=twist) with `npm run play`, or open `/trampoline.html?lab=twist` on the hosted site. Remove `lab=twist` for ordinary Free Play. The trial adds **Flip carry** and **Brake time** sliders to Free Play. Free Play uses tap spacing for twist speed. The trial uses flip speed at the first wrap and accepts twist taps on the bed. Both support **Shift + ↑** for a quarter twist and **A** for puck.

In both versions, a single tap from layout keeps the arms straight. Linked taps less than 175 ms apart draw the arms in. Spacing them farther apart lets the arms extend again. The trial also uses the spacing of taps queued on the bed.

For a straight takeoff into pike, hold **F** and add **D**. The first 95 ms after toe-off gradually build the extra rotation. At full charge, folding immediately gives about 645°/s, folding at 50 ms gives 679°/s and completing the straight takeoff gives 709°/s. Waiting longer leaves less time in pike. [Compare the previous takeoff](http://127.0.0.1:5280/?lab=twist&curve=gentle) with the same twist timing.

Hold **F** through a straight flip. Try six quick **↑** taps together, then try a pair on each flip. A fresh arm wrap from layout adds 6% flip speed for 180 ms and fades back to the original rate by 330 ms. Queued taps extend the wrap. Release **F** to slow the flip even while the twist finishes.

**Flip carry** sets the final flip speed after you release **F** during or after a straight twist. Its range is 0–25% in quarter-point steps. The default 1.25% takes a 552°/s layout down to about 7°/s.

**Brake time** sets how long it takes to reach that speed after the 100 ms opening. Drag from 0 to 400 ms in 5 ms steps. The default is 150 ms. At 0 ms the speed drops immediately once open. At 0% carry the flip still turns during braking and stops if there is enough time before touchdown.

Both settings apply on the next opening and stay in the URL across retries. Compare [150 ms](http://127.0.0.1:5280/?lab=twist&flipCarry=1.25&brakeMs=150) with [400 ms](http://127.0.0.1:5280/?lab=twist&flipCarry=1.25&brakeMs=400) at the same carry. A layout without a twist still drops to 20% after its opening. [Compare the earlier trial](http://127.0.0.1:5280/?lab=twist&curve=takeoff) with the same inputs.

Hold **F** underneath **S** or **D**. Tap **↑** while folded or while opening to use the same twist timing from tuck and pike. Both open to a straight twist. Once the body has fully returned to layout, the ordinary layout timing applies.

Hold **A** for puck. Arms stay down when flipping in puck, bend for a half twist and stay straight for a quarter. Release **A** mid-turn to straighten and press it again to return to puck. The twist continues on its original clock.

The faster you flip when you start the first twist from layout, the longer a twist takes. The game samples flip speed before the wrap adds its boost. The extra time per full twist rises from 35 ms at 276°/s to a maximum of 140 ms at 552°/s. Each successive full turn takes another 10 ms. Pausing between wraps keeps that pace and turn count until you land. These are gameplay settings for the trial.

[Play the earlier curve](http://127.0.0.1:5280/?lab=twist&curve=chart) to compare the steeper slowdown after 1½ twists. Pike exits, puck twists and regular Double Mini keep their previous timing.

### Rotation lab

[Compare two movements](http://127.0.0.1:5280/rotation.html) after `npm run build:site` and `npm run preview`. To use it offline, run `npm run rotation` and open `dist/rotation.html`. This separate study leaves the playable games, their HUD and saved runs unchanged.

Start with **Twist**, pin B as A, then shorten B’s middle hold by 50 ms. Scrub past the return to pike. Compare flip speed, accumulated rotation and tilt at the same time. [Methods, reference footage and reproducible runs](studies/rotation/README.md).

## Double Mini

Run `npm run dmt` after installing dependencies, then open `web/dmt/index.html` in a WebGL 2 browser. Tap **Run**, then tap **Jump** on the green runway stripe. Pressing Space twice works too. [Double Mini practice](web/dmt/README.md) covers the flat bed and replays. The [iPhone review build](mobile/dmt/README.md) adds two-thumb controls and a double pike example.

[Try the Trampoline flight rules on the Worlds bed](http://127.0.0.1:5280/dmt/?bed=worlds&lab=twist) with `npm run play`. In the browser trial, use the bed menu to compare **Trial** and **Worlds** between passes. [Controls and examples](web/dmt/README.md#trampoline-flight-trial).

## Trampoline for iPhone

Use a full Git clone so the mobile build can read its pinned athlete artwork. On a Mac, install the root dependencies with `npm ci`, then run `cd mobile`, `npm ci` and `npm test`. The [iOS guide](mobile/README.md) covers Xcode signing, device installation, touch controls and performance checks.

## Athlete study

Open the [athlete study](web/turntable.html) to inspect either faceless gymnast under fixed competition lights. Pick a pose and switch gymnasts or outfits while keeping the same angle and zoom. The viewer leaves your game selections alone. The export button saves the current 3D view as a PNG.

[Inspect the female gymnast](http://127.0.0.1:5280/turntable.html?athlete=female&pose=standing&angle=60) or [compare a seat drop](http://127.0.0.1:5280/turntable.html?pose=seat&angle=45) on the local server. Compare is available on the men’s model, matching the original pose paintings. Drag to orbit, press an arrow key to step one degree or hold Shift to step 45°. Drag vertically to tilt the model with Compare off, or to pan when zoomed in.

The [desktop athletes](web/cast/ORIGIN.md) are two different fits of Meta’s Momentum Human Rig. They have continuous, featureless heads and separate hair. The same dressed surfaces are used in the games and the viewer. [Reproduce the Blender Cycles stills and contact shading](scripts/athlete/cycles/README.md) to check the fit under studio or venue lighting.

### Earlier studies

![The playable gymnast in the practice gym](design/renders/in-flight.png)

[Watch the fabric and muscle close-ups](design/renders/material-study.mp4) · [See a triple pike in Free Play](design/renders/motion/pike.mp4) · [Watch the 20-second preview](design/renders/showcase.mp4) · [Compare the model with the paintings](design/renders/reference-match.mp4) · [Watch the same jumps before and after](design/renders/before-after.mp4) · [See all ten poses](design/renders/comparisons)

The [ten reference sheets](design/reference-turns/README.md) are original artwork with eight painted angles per pose. [Turntable videos](design/renders/turns) use one rig rotated through 360 distinct camera positions, one degree per frame. The [practice clips](design/renders/motion) use the Free Play engine and include a slower second camera. The [material notes](design/materials/README.md) explain how skin and fabric follow the moving athlete.

## Develop

Use Node 24 or newer. The project uses Three.js and esbuild. The [measuring rig notes](pose/assets/SOURCES.md) cover the original MakeHuman geometry. See [desktop rendering](design/materials/desktop.md) for the visible meshes, materials, and lighting.

```sh
npm ci
npm test
npm run build
```

Free Play starts in `web/practice.js`. Double Mini starts in `web/dmt/game.js`. Each game's `build.mjs` bundles the game and assets into a standalone `index.html`. Free Play ships prebuilt. Run `npm run build` to generate both pages after cloning.

For the hosted site, `npm run build:site` splits the two games into shared, content-hashed files under `dist/game/`. Both games and the pose viewer fetch the selected gymnast's model and textures from the same URLs. The viewer only requests a reference painting when Compare is open. Each standalone page still works offline.

Both games and the pose viewer open in side view. Choose a competition venue to see the audience in the lower stands. The training gym stays empty. For lighter rendering, pause with **Esc** (**H** during a Double Mini replay) and turn on **Reduce GPU use**. This limits the picture to 60 fps and a 1280 × 720 pixel budget. Controls, physics and scoring keep their original timing.

The [desktop rendering notes](design/materials/desktop.md) link the competition footage, camera angles and frame-time checks. Both games use WebGPU at startup when available to calculate lighting for the gym and competition halls. WebGL 2 draws the action. Browsers without WebGPU can still play offline.

The games use the [shared math library](engine/README.md). The browser builds embed WebAssembly and the iPhone app compiles the same C++ directly. No compiler is needed for ordinary web builds. Run `npm run test:wasm` to exercise the browser engine or `npm run check:release` to compare both browser paths against the previous release in Git.

The browser and iOS trampoline games share the [landing and frame interpolation code](proofs/README.md). Run `npm run check:contact` to reproduce the original jitter and measure the correction. Add `-- --sweep` for the 600 release timings.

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
