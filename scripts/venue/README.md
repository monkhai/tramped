# Desktop venue artwork

The two standalone games and their hosted versions read the same [eleven local assets](../../web/film/assets). Playing, building and testing the game does not require Blender or access to an image service. The instructions below reproduce the artwork when the room geometry, illumination or equipment changes.

## Source files

The walls, fittings, roof, seating, equipment and signs are built from the geometry and lettering in this repository. The window view and court grain use two [CC0 assets from Poly Haven](https://polyhaven.com/license). Download them into a scratch directory for this optional bake. Keep the original files and intermediate renders out of the game bundle.

| Source | Input | SHA-256 |
| --- | --- | --- |
| [Ballawley Park](https://polyhaven.com/a/ballawley_park) | [ballawley_park_2k.hdr](https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/ballawley_park_2k.hdr) | `640ac474a02533439f8e12a491d56ae9d3c1a4d8673598b8970cfb1de4c49068` |
| [White Maple Veneer](https://polyhaven.com/a/white_maple_veneer) | [white_maple_veneer_diff_1k.jpg](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/white_maple_veneer/white_maple_veneer_diff_1k.jpg) | `0cdcb6d726ca7e6039ab0eeb2b1828a0ef188b43c2370972cf6eebeaff76aaa0` |

## Rebuild

Use the locked Node dependencies and Blender 4.3.2 with Cycles. The script selects Metal. Pass `--cpu` to each invocation to run on another platform. Cycles denoising and colour management can vary by device and Blender version. The lighting calculations use scene-linear RGB. The gym uses AgX with medium high contrast. The three arenas use AgX with no additional contrast look, which retains shadow detail in the seating.

Run at the repository root with `BAKE` pointing at the scratch directory containing both inputs and `BLENDER` pointing at the Blender executable. Each call writes to one room subdirectory. Inspect `view.png` for the effect of the lights in a perspective view. The game uses the other renders.

```sh
set -eu
: "${BAKE:?set BAKE to an absolute scratch directory}"
: "${BLENDER:?set BLENDER to the Blender executable}"
source_dir="$PWD/scripts/venue"
bake_room() (
  cd "$BAKE"
  name="$1"
  scale="$2"
  samples="$3"
  shift 3
  "$BLENDER" -b --factory-startup --disable-autoexec --python-exit-code 42 \
    --python "$source_dir/bake.py" -- "$name" --out "$name" \
    --scale "$scale" --samples "$samples" --passes "$@"
)
```

### Full rebuild

```sh
node scripts/venue/equipment.mjs "$BAKE/frame.f32" "$BAKE/event.f32"
bake_room gym 1 512 props
bake_room gym 1.76 144 view front left right vault court probe contact bounce glare
bake_room bowl 1 64 portraits
bake_room bowl 1 96 officials
bake_room bowl 1.76 144 seats view front left right vault court probe contact bounce glare
for room in timber drape; do
  bake_room "$room" 1.76 144 seats view front left right vault probe bounce glare
done
node scripts/venue/pack.mjs "$BAKE"
node --test web/lighting.test.js web/film/*.test.js
```

For a proof, render only `--passes view` at `--scale .5 --samples 12`. Reusing the same output directory leaves passes you did not request in place. Regenerate all dependent passes before packing. Pass a second directory to `pack.mjs` to inspect a trial set without replacing the checked-in assets.

### Rebuild only the competition interiors

For changes to the galleries, drapes and seating, define `bake_room` as above and run this shorter sequence from the repository root. It needs no downloaded inputs.

```sh
bake_room bowl 1 64 portraits
bake_room bowl 1 96 officials
for room in bowl timber drape; do
  bake_room "$room" 1.76 144 seats front left right vault probe bounce glare
done
node scripts/venue/pack.mjs "$BAKE" --arenas
```

The target directory must contain the existing `lighting.bin`. This path preserves its gym panorama and diffuse grid, the gym walls and storage, and the shared floor atlas. Use the full recipe when changing the field lights, court, contact shadows or daylight hall.

For the Ariake roof, finals crowd and balcony, rebuild the Tokyo hall alone.
This preserves the other rooms' light probes and seating.

```sh
bake_room timber 1.76 144 seats front left right vault probe bounce glare
node scripts/venue/pack.mjs "$BAKE" --hall=timber
```

## What changes together

- **Competition floors.** [officials.py](officials.py) renders the eight seated judges from the front and the back. The packer reduces the sheet to 864 × 348 pixels. The [floor artwork](../../web/film/field-art.js) places it next to the signs, spare bed and flags in one texture. Changes to the [layouts](../../web/film/competition.md) only need the game and preview builds. Reuse the checked-in staff and mural images unless their artwork changes.

- **Walls and vault.** The four off-axis projections share an optical centre. [format.js](../../web/film/format.js) defines the common metre dimensions, atlas charts and edge gutters. A game point `(x,y,z)` is `(x,-z,y+height)` in Blender, with height 1.15 m for Trampoline and zero for Double Mini. The [terrace profile](../../web/film/terrace.js) follows the tiers built by `competition.py`.
- **Equipment and seats.** Keep the storage objects and lower seating hidden from the wall camera, while casting shadows and bouncing light. Rebuild `props` for the gym, or `seats` for each competition room. Their vertex colours are converted with the same display transform as the walls. Parallax comes from the actual meshes and the live camera.
- **Audience.** [gallery.py](gallery.py) builds clothed figures with different poses. The two upper galleries are part of the wall images. The isolated `portraits` pass renders 64 seated views for the lower bleachers into `bowl/gallery.png`. The packer fits them into eight rows of 48 × 96 pixel cells and leaves 32 white rows for the rails and remaining seats. Keep those dimensions in sync with [audience.js](../../web/film/audience.js). Occupied seats use six triangles and share the existing seating draws. The game keeps copies of a portrait at least four seats apart on the lower tier. The hanging banners in the curtain halls use the free edge of the perimeter map.
- **Ground.** The gym and the bowl each supply a court and a contact texture. All three competition halls share the same floor. The gym reflects the equipment, the moving bed and the athlete in the varnish. `equipment.mjs` exports only fixed hardware. A changed support, pad or platform needs a new export and `contact` pass. The moving trampoline surface, springs, gymnast, Double Mini equipment and scoring graphics are drawn in the browser.
- **Sun.** In the gym the west windows admit a low winter sun. The Blender travel direction `(1, .284, -.18)` is the opposite of the [live shader](../../web/film/sunlight.js) direction to the sun after coordinate conversion. Rebuild the gym, including its stored equipment and lighting probes, if the sun moves. Update the six-pane aperture test, live depth camera and court projection together when moving windows.
- **Bright sources.** The last pass, `glare`, isolates the emitters and visible sky from a single position. A [spherical filter](./glare.py) scatters their light at three angular scales. The [packer](./scatter.mjs) projects it into the three wall charts and the roof chart before WebP encoding. Keep this pass last because it replaces the materials.
- **Light.** The `probe` pass stores incident radiance in RGBE for filtering at load. Each hall has its own reflection panorama. The `bounce` pass samples 55 panoramas per room at three-metre intervals along the runway and two-metre intervals vertically. Only nine RGB coefficients of the cosine convolution per point survive packing. The four panoramas followed by the four coefficient grids make up `lighting.bin`, in the order given in [format.js](../../web/film/format.js). Check both GPU and CPU outputs with `node scripts/venue/check-light.mjs` in an environment with WebGPU, Chromium and Playwright Core.

Finish with the [game checks](../../design/materials/desktop.md#repeating-the-checks) and regenerate the [web preview artwork](../../design/home/README.md#arena-previews) from the packed rooms.
