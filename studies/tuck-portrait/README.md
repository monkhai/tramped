# Flight shapes

[Compare the five poses](../../design/renders/flight-shapes.png) or rotate them in the browser. The [reference sheets](../../design/reference-turns/README.md) guide the silhouette. Each figure is a separate, fixed sculpt of the same gymnast. The cloth and muscle shapes are modeled for that pose. The game, its joint positions, its transitions and the iOS renderer stay unchanged.

## Open the viewer

From the repository root, install dependencies with `npm ci` and run `npm run flight`. Open the printed loopback address. For an offline copy, run `npm run build:flight` and open `dist/flight-poses/index.html` directly. The HTML embeds all five meshes, the decoder and the stills.

- **All five** rotates the figures together. Choose a figure or its name to inspect it at the same angle. Append `#all`, `#tuck`, `#pike`, `#straight`, `#twist` or `#takeoff` to open a specific view.
- **3D view** lets you orbit by dragging. Use the wheel or pinch to zoom. On wide screens, the long poses have a full figure and a linked close-up. Click a point on the full figure to inspect it.
- **Studio** shows the Cycles still for the selected pose. The stills are also available without WebGL 2.
- Keys **1–5** select a pose. In 3D, the arrow keys rotate, Shift + arrows pan, **+** and **−** zoom and **0** resets.
- **Download** includes the selected web mesh and still. The local server also offers full Blender scenes placed in `dist/flight-poses/` before startup, named `Tuck.blend`, `Pike.blend`, `Straight.blend`, `Twist.blend` and `Takeoff.blend`.

To exercise the offline file and the local server in Chromium, run `npm run check:flight` after building. The check needs `playwright-core` and a compatible Chromium installation. Set `PLAYWRIGHT_PATH` to the package directory and `CHROMIUM_PATH` to the browser executable if installed separately. Set `FLIGHT_SCREENSHOTS` to save the review images.

## Rebuild a figure

Blender 4.3.2 generates each scene with Cycles, built-in modifiers and bundled NumPy. The scripts read no external meshes, images or game data. Run from the repository root. On macOS the usual executable is `/Applications/Blender.app/Contents/MacOS/Blender`.

```sh
blender --background --factory-startup --python-exit-code 1 \
  --python studies/tuck-portrait/portrait.py -- \
  --pose pike --out dist/flight-poses/pike --width 2016 --samples 92 --save

blender --background --factory-startup dist/flight-poses/pike/Pike.blend \
  --python-exit-code 1 --python studies/tuck-portrait/check.py
```

This writes `hero.png` and a self-contained `Pike.blend`. With `--save` the first view sets the saved camera. Press F12 in Blender to render, or orbit and use Numpad 0 to return to the camera. Add `--metal` after the script arguments to use an Apple GPU during generation. Saved files default to CPU. The default pose is tuck.

| Pose | Width | Samples | Additional cameras |
| --- | ---: | ---: | --- |
| tuck | 1600 | 92 | armhole, triceps, hands, knuckles |
| pike | 2016 | 92 | grip, waist, floor, ankle |
| straight | 944 | 88 | arm, touch, waist, legs |
| twist | 944 | 88 | guard, closed, bent, diagonal |
| takeoff | 904 | 88 | raised, reach, high, nape |

Use `--views hero,profile,front,reverse,back` to render multiple angles of the same figure. For a quick check, use `--block --clay --width 320 --samples 8`. Omit `--block` for a clay rendering with full detail.

## Rebuild the browser assets

```sh
blender --background --factory-startup dist/flight-poses/pike/Pike.blend \
  --python-exit-code 1 --python studies/tuck-portrait/web_model.py -- \
  design/renders/flight --samples 50

node -e "require('sharp')('dist/flight-poses/pike/hero.png').webp({quality:95,smartSubsample:true,effort:5}).toFile('design/renders/flight/pike.webp')"
npm run build:flight
```

`web_model.py` reduces the mesh, preserves the garment edges, bakes the lighting into vertex colors and exports a Draco-compressed GLB. The viewer adds moving highlights and surface texture. The GLB uses unlit materials for viewing outside the study.

## Geometry checks

The check reopens the saved scene at its render subdivision levels and inspects the main surfaces for nonfinite vertices, self-intersections and missing dependencies. The following checks cover contacts that can be hard to see in the main view.

- **Hands.** In tuck and pike, each arm has five vertex groups marking the underside of its finger pads. At least three points in each group must be within 1 mm of the trousers. The test rejects triangles crossing the fabric and checks that the hands stay on their own side. In straight the hands meet the thighs. In twist one arm crosses the chest and the fists meet within 2 mm without intersecting. Takeoff checks overhead reach.
- **Armholes.** Neither arm may cross the outer surface of the singlet. The check temporarily hides the inward-facing lining to test this. The center of the piping must stay outside the skin on both shoulders. Any gap between the inside of the piping and the skin must fit within the backing fabric’s thickness. The check samples each knot and the quarter points of every segment, including the closing segment.
- **Stitching.** Each trouser seam follows the folds left by the grip. The raised thread must touch the subdivided fabric at each control point and at quarter intervals along each segment.
- **Waist.** At each paired sample on the inner and outer edges of the turned elastic, an inward ray must hit the front surface of the singlet within 8 mm. The reported distance includes the thickness of the raised edge. It measures how far the cloth sits behind that edge.

The extended poses also check the sock openings and the hairline. In takeoff the raised arms must clear the scalp and both ears. In pike the chest clears the thighs and the face stays within 4 mm of the shins without intersecting them. Inspect the rendered views for proportions, folds, lighting and contacts between other parts.

## Modeling notes

- `forms.py` builds curved sections, sweeps and joined volumes. Drawing coordinates are forward, down and lateral. One unit is 2.5 mm.
- `head.py` and `figure.py` build the bowed head, neck, ears and short curls. Individual strands follow coiled guides.
- `arms.py` blends the shoulder diagonally into the upper arm and places each grip on its own shin. Each finger curves through the knuckles to a flattened pad. Voxel remeshing joins the hand, fingers and arm. `sculpt.py` shapes the triceps and its flatter tendon, then compresses the inside of the upper arm against the chest.
- `waist.py` supplies a shared curve for the singlet hem, turned elastic and trouser panels. `singlet.py` fits the side panels around the underarms before tracing the bindings along the openings.
- `trousers.py` shapes the seat, knee folds and seams. Each trouser leg responds independently to the nearby palm and forearm. A smoothing pass spreads the pressure to neighboring vertices while keeping the seam shared.
- `surfaces.py` and `portrait.py` supply the procedural materials, studio lights and orthographic camera.
- `flight.py` assembles pike, straight, twist and takeoff in the hip frame. `trunk.py` fits the head, shoulders and singlet. `extension.py` folds the trousers over the hips and shapes the knees and cuffs.
- `reach.py`, `relief.py` and `palm.py` shape the arms and hands for each position.

[Compare the upper body before and after the revision](../../design/renders/flight-arms.png). These pairs show the relaxed arm, the bent arms in twist and the raised shoulders in takeoff.

For the progression of the tuck, see the [portrait](../../design/renders/tuck-portrait.png) and earlier comparisons of the [upper arm](../../design/renders/tuck-upper-arm.png) and [waist and grip](../../design/renders/tuck-details.png).
