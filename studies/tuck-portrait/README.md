# Tuck portrait

[Open the rendered still](../../design/renders/tuck-portrait.png) to see the single closed tuck. The [upper arm comparison](../../design/renders/tuck-upper-arm.png) shows the revised armhole and triceps beside the previous pass. The [waist and grip comparison](../../design/renders/tuck-details.png) shows the first sculpt beside the revised one from matching cameras. The target is the second figure in the top row of the [tuck sheet](../../design/reference-turns/tuck.png). The other paintings guide the side and back. Their projections differ slightly, so the three-quarter view takes priority.

Blender creates the whole scene from the Python files in this directory. It uses Cycles, built-in modifiers and Blender’s bundled NumPy. It reads no external art, athlete meshes, textures or game data. The painting is only a visual reference.

## Render the portrait

Run from the repository root with Blender 4.3.2. Use the Blender executable in place of `blender` if it is outside your PATH. On macOS the usual executable is `/Applications/Blender.app/Contents/MacOS/Blender`.

```sh
blender --background --factory-startup --python-exit-code 1 \
  --python studies/tuck-portrait/portrait.py -- \
  --out dist/portrait --width 1600 --samples 96 --save
```

Open `dist/portrait/hero.png` for the still. The self-contained `dist/portrait/Tuck.blend` opens at the first camera angle. Press F12 to render the saved scene. It defaults to CPU for portability. Add `--metal` after `--save` in the build command to use an Apple GPU for the command-line render.

## Inspect the forms

Use `--block --clay` to inspect the main volumes at low cost. Drop `--block` to inspect the final geometry with a clay material. The view names move one camera around the same pose.

```sh
blender --background --factory-startup --python-exit-code 1 \
  --python studies/tuck-portrait/portrait.py -- \
  --out dist/portrait/block --block --clay --width 440 --samples 10

blender --background --factory-startup --python-exit-code 1 \
  --python studies/tuck-portrait/portrait.py -- \
  --out dist/portrait/clay --clay --width 640 --samples 20 \
  --views hero,profile,front,reverse,back
```

For a closer look, run a color pass with the detail cameras. `armhole` follows the binding under the front of the shoulder. `triceps` shows how the back of the upper arm tapers into the elbow. `torso` shows the back and both shoulders, `waist` looks down the waistband, `hands` shows the two grips and `knuckles` follows the wrist into the fingers. The other close views are `grip`, `shoulder`, `head` and `cloth`.

```sh
blender --background --factory-startup --python-exit-code 1 \
  --python studies/tuck-portrait/portrait.py -- \
  --out dist/portrait/details --width 880 --samples 44 \
  --views armhole,triceps,torso,waist,hands,knuckles
```

To inspect the saved model in Blender, orbit in the viewport and press Numpad 0 to return to the camera. In View Layer Properties, set Material Override to `Clay` for a clay render. Clear the override to restore the original materials.

## Check a saved scene

```sh
blender --background --factory-startup dist/portrait/Tuck.blend \
  --python-exit-code 1 --python studies/tuck-portrait/check.py
```

The check reopens the saved scene at its render subdivision levels and inspects the main surfaces for nonfinite vertices, self-intersections and missing dependencies. It also checks four contacts that can be hard to see in the main view.

- **Hands.** Each arm has five vertex groups marking the underside of its finger pads. At least three points in each group must be within 1 mm of the trousers. The test rejects triangles crossing the fabric and hands that extend through the center plane.
- **Armholes.** Neither arm may cross the outer surface of the singlet. The check temporarily hides the inward-facing lining to test this. The center of the piping must stay outside the skin on both shoulders. Any gap between the inside of the piping and the skin must fit within the backing fabric’s thickness. The check samples each knot and the quarter points of every segment, including the closing segment.
- **Stitching.** Each trouser seam follows the folds left by the grip. The raised thread must touch the subdivided fabric at each control point and at quarter intervals along each segment.
- **Waist.** At each paired sample on the inner and outer edges of the turned elastic, an inward ray must hit the front surface of the singlet within 8 mm. The reported distance includes the thickness of the raised edge. It measures how far the cloth sits behind that edge.

These checks cover the static sculpt. Inspect the rendered views for proportions, folds, lighting and contacts between other parts.

## Modeling notes

- `forms.py` builds curved sections, sweeps and joined volumes. Drawing coordinates are forward, down and lateral. One unit is 2.5 mm.
- `head.py` and `figure.py` build the bowed head, neck, ears and short curls. Individual strands follow coiled guides.
- `arms.py` blends the shoulder diagonally into the upper arm and places each grip on its own shin. Each finger curves through the knuckles to a flattened pad. Voxel remeshing joins the hand, fingers and arm. `sculpt.py` shapes the triceps and its flatter tendon, then compresses the inside of the upper arm against the chest.
- `waist.py` supplies a shared curve for the singlet hem, turned elastic and trouser panels. `singlet.py` fits the side panels around the underarms before tracing the bindings along the openings.
- `trousers.py` shapes the seat, knee folds and seams. Each trouser leg responds independently to the nearby palm and forearm. A smoothing pass spreads the pressure to neighboring vertices while keeping the seam shared.
- `surfaces.py` and `portrait.py` supply the procedural materials, studio lights and orthographic camera.

The pressure folds are specific to this static pose. Retopology, rigging, moving cloth, browser rendering and the game are outside this study.
