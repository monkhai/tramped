# Tramped

A 3D trampoline practice game in the browser. Build height, set a rotation, change shape in the air and link your next skill on landing. The game has one gym, one gymnast and continuous free play.

## Play High Bounce

Download the repository, open [the standalone game](web/index.html) in a WebGL 2 browser, then choose **Menu → Physics → Try High bounce with max stats**. The bundled HTML includes the game assets and works offline.

To start the same mode directly on a local server, run the following command from the repository root.

```sh
npm run play
```

[Open High Bounce with max stats](http://127.0.0.1:5280/?start=1&feel=spring&bed=return&stats=max)

| Key | Action |
| --- | --- |
| Space | Hold through contact to build height |
| ← or → | Hold to charge a flip, release on the bed or as you rise |
| S, D, F | Hold tuck, pike or layout. Release to open |
| ↑ | Add half a twist. A tuck moves into puck, a pike opens to straight |
| C | Cycle cameras |
| R | Recenter after a miss |
| Esc | Pause, reassign keys or tune the physics |

**Height run** demonstrates a series of linked jumps. **Menu → Triple tuck** shows a charged back flip with a timed opening. The demo pauses your own session and returns to it afterwards.

**Menu → Seat drop** shows an upright pike landing. Hold D into contact, then release it to return to feet. The athlete extends the wrists, turns both palms down beside the hips and points the fingers toward the toes. The hand contact follows the webbing visually without adding another jump impulse. [Play the demo](http://127.0.0.1:5280/?start=1&feel=spring&bed=return&stats=max&demo=seat) or [watch the close-up](design/renders/motion/seat.mp4).

## Double Mini

Run `npm run dmt` after installing dependencies, then open `web/dmt/index.html` in a WebGL 2 browser. Hold Space for the run-up and release in the green stripe to hurdle. [Double Mini practice](web/dmt/README.md) covers the two pass types, power on the flat bed and replay controls.

## Power Tumbling

Run `npm run tumbling` after installing dependencies, then open `web/tumbling/index.html` in a WebGL 2 browser. Connect eight skills on the sprung track. Press **T** after a pass to try the other control mode from the same hurdle. [Power Tumbling practice](web/tumbling/README.md) explains the controls, snapdown timing and replay.

## Athlete study

![The playable gymnast in the practice gym](design/renders/in-flight.png)

[Watch the fabric and muscle close-ups](design/renders/material-study.mp4) · [See a triple pike in Free Play](design/renders/motion/pike.mp4) · [Watch the 20-second preview](design/renders/showcase.mp4) · [Compare the model with the paintings](design/renders/reference-match.mp4) · [Watch the same jumps before and after](design/renders/before-after.mp4) · [See all ten poses](design/renders/comparisons)

Open the [standalone viewer](web/turntable.html) or [compare the seat drop locally](http://127.0.0.1:5280/turntable.html?pose=seat&angle=45). Drag to orbit and use the arrow keys to step a degree. Shift with an arrow moves 45°. Toggle Compare to see the model alone and drag vertically to tilt. When zoomed, drag up or down to inspect details.

The [ten reference sheets](design/reference-turns/README.md) are original artwork with eight painted angles per pose. [Turntable videos](design/renders/turns) use one rig rotated through 360 distinct camera positions, one degree per frame. The [practice clips](design/renders/motion) use the Free Play engine and include a slower second camera. The [material notes](design/materials/README.md) explain how skin and fabric follow the moving athlete.

## Develop

Use Node 22.18 or newer. The project uses Three.js and esbuild. The [asset notes](pose/assets/SOURCES.md) credit the MakeHuman base mesh and describe the fitting process.

```sh
npm ci
npm test
npm run build
```

The browser game lives in `web/`. Its entry point is `practice.js`, and `build.mjs` bundles the game and assets into `index.html`.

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

Open `../tramped-high-bounce/studies/physics/index.html` and choose High Bounce as above.
