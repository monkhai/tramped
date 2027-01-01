# Tramped pose study

Run `npm ci` and `npm run sculpt` from the repository root. Open the [local viewer](http://127.0.0.1:5281/sculpt.html) in a WebGL 2 browser. The build fits the surfaces before the server starts. Set `PORT` to use a different loopback port.

For a portable copy run `npm run build:sculpt`. You can open `dist/sculpt.html` directly, offline. It contains the mesh, pose corrections, recordings, fabric textures, reference sheets, renderer, WebAssembly and license notices. The separate `dist/sculpt-fit.json` contains measurements. Neither file is part of the game or site build.

## Look at the motion first

The page opens on the tuck at 45°. Press **Play** to see takeoff → tuck → straight at 0.1×. Try **Model** at 0.05× to watch the grip. Turn on the lock to keep the same scale when paused. Scrub through frames 14–18 and 22–27 or use **Shift + ← / →** to move a quarter tick. **B** switches between the original fitted male study mesh and the sculpt. The switch includes the lighting and fabric finish.

The four sequences join pairs of [Free Play recordings](../shapes/motion.js) at their shared pose. The menu also contains all nine individual transitions. Each uses the forward recording and its original clock. The view holds the somersault level and removes flight translation so that the body stays in view. Each integer tick uses the recorded display angles. Between ticks the viewer samples the angle channels linearly and evaluates the rig again.

Choose **Poses** to see all nine sheets. Tuck, pike, straight and takeoff open in a sequence. Standing, twist, front drop, back drop and seat drop are still turntables. Use **Back to motion** to return to the previous sequence.

| Control | Action |
| --- | --- |
| Space, ← / → | Play or pause, step one tick |
| Drag, scroll | Orbit, zoom |
| Shift + drag, two fingers | Pan, or pan and pinch |
| [ / ] | Step through the eight reference angles |
| 0, double-click | Reset pan, tilt and zoom at the nearest painted view |

In **Compare** and **Overlay**, the painting stays on the selected pose as the gymnast moves. Click a pose label on the timeline to select its painting. The reference snaps to the closest 45° view and stays level when you tilt the camera. The model can turn freely between views. Use the thumbnails to compare the two at the same angle.

## How the correction works

1. [Read the sheets](fit/sheets.mjs) using the same crops and handedness as the [reference viewer](../../web/visuals/registration.json). The overlays use the original [paintings](../../design/reference-turns). The model gets no pixels from them.
2. [Shape the anatomy](fit/anatomy.mjs) on the posed HM08 study mesh. The tuck, takeoff and straight have additional work on the shoulder, neck, hand, knee, seat and foot. The inner grip pads and loaded surfaces have separate constraints.
3. [Fit one 3D field](fit/outline.mjs) to the silhouettes. First use the two profiles, front and rear, then evaluate all four diagonals. Refine with all eight views. Each contour sample constrains only directions visible from its camera. Skin and cloth in contact move through the same smooth lattice.
4. [Bake](fit/bake.mjs) each correction at 1/32 mm resolution. At playback [transport](field.js) those small offsets with the current bones. A patch near a joint blends two local frames. Pose weights depend on angles, so scrubbing backward and changing camera angle produce the same surface.
5. [Guide the hands](grip.js) around the moving shins with separate frames for the palm and forearm. [Contact shading](contact.js) follows the depth of the resulting geometry. Muscle and cloth shapes are pose driven. This study does not simulate tissue or cloth dynamics.

## Checks and limits

- `npm run test:sculpt` bakes with the JavaScript implementation and tests the result on the WebAssembly rig. It checks the recorded clock, joint transforms, held poses, return scrubs, palm and fingertip contact, arm reach and knee clearance at quarter-tick intervals.
- After a build, `npm run check:sculpt` opens the actual HTML in Chromium. Set `PLAYWRIGHT_PATH` to a local installation of `playwright-core` and `CHROMIUM_PATH` to a browser executable if they are outside the normal lookup paths. Optionally set `SCULPT_SCREENSHOTS` to a directory to keep the screenshots.
- `node studies/sculpt/build.mjs --capture` also exposes `window.draw({id, at, angle, width, height, locked: 1})` for deterministic offline frame capture. Pass `name` in place of `id` and `at` for a held pose. Run the normal build again to remove this hook.

The fit report gives intersection over union of foreground masks in order from 0° to 315° in 45° steps. Each image uses a single uniform scale and centre. Compare `before` with odd indices of `axial` to evaluate the four views excluded from the first pass. The final `after` scores use the quantized result after all eight views have contributed. Silhouette scores cannot measure the realism of the fingers, fabric, facial planes or intermediate motion.

The contact test measures nearby hand vertices against triangles of the corresponding trouser leg, including the release. It is a sampled check on specific surfaces and clips. It cannot rule out every intersection or predict other moves, athletes, devices or frame rates.
