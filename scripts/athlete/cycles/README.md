# Photographing the gameplay athletes in Blender Cycles

Both desktop games and the [pose viewer](../../../web/turntable.html) load the
[two finished gymnasts](../../../web/cast). Nothing here runs at game startup.
The renderer in the browser is Three.js and WebGL 2. Cycles renders the still
photographs and computes the pose-dependent ambient visibility used in play.

## Render a standing pair

Use the repository's locked Node dependencies, Chromium with WebGL 2 and
floating-point colour attachments, and Blender 4.3.2. Set `CHROMIUM_PATH` to
the browser executable. The converter imports `playwright-core` by default.
Set `PLAYWRIGHT_PATH` to its entry module if installed separately. Run the
commands at the repository root. Use an empty scratch directory outside
the repository. The charts for both athletes can take several hundred MB.

```sh
set -eu
: "${BLENDER:?set BLENDER to the Blender executable}"
: "${WORK:?set WORK to an absolute scratch directory}"
mkdir -p "$WORK"
node scripts/athlete/cycles/export.mjs --out "$WORK/models" --steps 12
photograph() {
  "$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 42 \
    --python scripts/athlete/cycles/render.py -- "$@"
}
photograph "$WORK/models" --out "$WORK/pair.png" --kind studio --angle 0 \
  --width 1440 --height 1640 --samples 128
```

The default device is Metal. Pass `--cpu` to `photograph` where needed. Add
`--blend "$WORK/pair.blend"` to keep an editable still scene with its charts
packed. The scene stores the exported pose. The working rig lives in the
game. To reproduce another pose, use `--poses tuck` on both commands. The
[pose list](../../../web/visuals/stills.js) gives the other names. Filter
at export with `--model female` and at render with `--models female`.
Supply a kit to the exporter, for example `--kit birmingham-2023`. The
exporter applies the cut and print for each gymnast separately. To inspect
a sleeveless leotard use `--model female --kit pamplona-2025`. See the
[women’s competition references](../../../web/arenas/README.md#womens-competition-leotards)
for each event. Omitting the kit keeps both training designs.

The export samples final posed vertices, normals, material data and strand
directions. Vertices are in metres. The coordinate conversion takes game
`(x,y,z)` to Blender `(x,−z,y)`. A pair of triangles shares each square
in a per-face atlas. `--steps` is the number of intervals along one
triangle edge. The material charts contain reflectance, normal direction,
roughness, skin coverage, fabric type and fibre direction. Lighting and
the lens come from Cycles. The strands come from the exported locks.

## Competition apparatus

```sh
node scripts/athlete/cycles/apparatus.mjs "$WORK/frame" birmingham-2023
photograph "$WORK/models" --kind bowl --apparatus "$WORK/frame" \
  --out "$WORK/competition.png" --raise-by 1.15 --angle 64 --lift .73 \
  --focus 1.92 --span 2.68 --distance 7.5 --width 1856 --height 1460 \
  --aperture 3.8 --ev .55 --samples 96
```

The frame and pads use the game's static geometry. The woven bed is a
separate unloaded surface, so this setup is for standing studies only.
`--kind gym` uses the [venue inputs](../../venue/README.md). Pass
`--sky-image` with the path to the Ballawley Park HDR image. Other
competition interiors are `timber` and `drape`.

## Rebuild a body or its contact shading

The finished meshes are derivatives of Momentum Human Rig v1.2.2.
Follow [the asset notice and verified hashes](../../../web/cast/ORIGIN.md).
Extract `rig.npz` and `lod0.npz` into `$WORK/source`. Use Python 3.12
with NumPy 2.2.4 and SciPy 1.15.3. The [identity fit](../cast/identity.py) is separate for
each athlete. The packer removes the original facial region, closes the
opening with a smooth patch, fits the clothing and socks, and transfers
weights to the game's driver and the finger joints. Keep the original
archive outside the repository.

[Shoulder fitting](../cast/shoulder.py) solves the dressed surface in
seven reference frames. It stores displacements and normals only near
the shoulder. The games sample the resulting table from the existing arm
angles, including when drawing the shadows and the maple reflection.

```sh
python3 scripts/athlete/cast/pack.py "$WORK/source" --out web/cast
node scripts/athlete/cycles/export.mjs --out "$WORK/geometry" --poses all --steps 0
photograph "$WORK/geometry" --visibility --samples 1024 --out "$WORK/sky" \
  --poses tuck pike straight twist takeoff front back seat standing
python3 scripts/athlete/cast/pack.py "$WORK/source" --out web/cast --visibility "$WORK/sky"
node --test web/cast/*.test.js web/film/body-depth.test.js
```

The first pack creates dressed meshes with uniform visibility. Step zero
exports only geometry. For standing, straight, tuck and pike the second
visibility pass excludes hand occluders to measure how much light returns
when a grip opens. Runtime storage uses nine visibility planes, one unused channel
and two release channels per vertex. Changing topology or vertex order requires a
fresh bake. Regenerate material charts after changing any mesh or shader.

The [textile atlas](../../../web/cast/textile.webp) contains eight
garment samples from two generated design studies. For a new design,
adapt the panel coordinates in [textile.mjs](../cast/textile.mjs) to the
front and rear views in `competition-man.png` and `competition-woman.png`
and run `node scripts/athlete/cast/textile.mjs "$WORK/studies"` with
`cwebp` available. Only fabric data enters the atlas. The source sheets
are excluded from the distribution.
