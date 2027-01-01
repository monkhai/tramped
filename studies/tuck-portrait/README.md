# Tuck portrait

[Open the rendered still](../../design/renders/tuck-portrait.png) to see the single closed tuck. This is a new model of the faceless adult gymnast. The target is the second figure in the top row of the [tuck sheet](../../design/reference-turns/tuck.png). The other paintings guide the side and back. Their projections differ slightly, so the three-quarter view takes priority.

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

The detail views are `grip`, `shoulder`, `head` and `cloth`. To inspect the saved model in Blender, orbit in the viewport and press Numpad 0 to return to the camera. In View Layer Properties, set Material Override to `Clay` for a clay render. Clear the override to restore the original materials.

## Check a saved scene

```sh
blender --background --factory-startup dist/portrait/Tuck.blend \
  --python-exit-code 1 --python studies/tuck-portrait/check.py
```

This reloads the full sculpt and checks for missing geometry, nonfinite vertices and external image dependencies. It checks the main surfaces for intersecting nonadjacent faces, verifies both arms clear the trousers and samples each finger pad within 1 mm of the cloth. A separate check keeps each hand on its own side of the center line. Review the still for shapes, lighting and other contacts.

## Modeling notes

- `forms.py` builds curved sections, sweeps and joined volumes. Drawing coordinates are forward, down and lateral. One unit is 2.5 mm.
- `head.py` and `figure.py` build the bowed head, neck, ears and short curls. Individual strands follow coiled guides.
- `arms.py` fits the fingers to the shin. Voxel remeshing joins the hand, fingers and arm. `sculpt.py` adds tapered strokes to the vertices in object space.
- `singlet.py` constructs the garment from its panels and traces the armhole and neck bindings. `trousers.py` shapes a continuous seat, knee folds and stitched seams. A nearest-surface pass presses the cloth under the hands and forearms and spreads the displacement to neighboring vertices.
- `surfaces.py` and `portrait.py` supply the procedural materials, studio lights and orthographic camera.

The pressure folds are specific to this static pose. Retopology, rigging, moving cloth, browser rendering and the game are outside this study.
