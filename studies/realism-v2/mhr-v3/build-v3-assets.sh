#!/bin/bash
# Run from a matching project checkout on the paired M2 via rex_job.py.
# MHR_V3_MOTION_FIXTURES can point to another copy of the paired motion fixtures.
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
root="${MHR_V3_ROOT:-/tmp/tramped-mhr-v3}"
work="$root/integrator"
shared="$root/shared"
out="${1:-$work/rebuilt-assets}"
blender="${BLENDER_BIN:-/Applications/Blender.app/Contents/MacOS/Blender}"
builders="$repo/scripts/realism-v2/mhr-v3"
male="$shared/repo/male.bin"
fixtures="${MHR_V3_MOTION_FIXTURES:-$root/collision-feet}"
transition_frames="$fixtures/transition_frames_private.json"
supplemental_frames="$fixtures/supplemental-transition-frames.json"

test -x "$blender" || { echo "Blender is unavailable at $blender" >&2; exit 1; }
cmp -s "$male" "$repo/web/cast/male.bin" || {
  echo "The shared male.bin must match the checkout before building MHR-v3" >&2
  exit 1
}
for builder in export_pose_matrices.mjs build_feet_socks.py bake_lush_hair_atlas.py \
  build_head_skin_hair.py build_draped_clothes.py; do
  test -f "$builders/$builder" || { echo "Missing builder $builders/$builder" >&2; exit 1; }
done

mkdir -p "$work"
stage="$(mktemp -d "$work/rebuild.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
assets="$stage/export"
mkdir -p "$assets/textures"
ln -s "$shared" "$stage/shared"

# The garment simulation uses the fitted pose matrices and both sculpt deltas.
cd "$repo"
node "$builders/export_pose_matrices.mjs" "$assets/pose_matrices.json"
node --input-type=module - "$male" "$assets/pose_matrices.json" "$transition_frames" "$supplemental_frames" <<'NODE'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync, statSync} from 'node:fs'
import {dirname, resolve} from 'node:path'

const [male, poseFile, ...fixtures] = process.argv.slice(2)
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const poseHash = sha256(poseFile)
const rawBodyHash = sha256(male)
for (const file of fixtures) {
  const fixture = JSON.parse(readFileSync(file))
  assert.equal(fixture.poseManifestSha256, poseHash, `${file} must match the generated poses`)
  assert.equal(fixture.rawBodySha256, rawBodyHash, `${file} must match male.bin`)
  const skin = Object.values(fixture.poses).filter(pose => pose.posedSkin)
  assert.ok(skin.length, `${file} must contain posed skin fixtures`)
  for (const {posedSkin} of skin) {
    const name = typeof posedSkin === 'string' ? posedSkin : posedSkin.file ?? posedSkin.path
    const path = resolve(dirname(file), fixture.packedSkin.dir, name)
    assert.equal(statSync(path).size, fixture.packedSkin.vertexCount * 3 * 4, `Invalid posed skin: ${path}`)
  }
}
NODE
"$blender" -b --python-exit-code 1 --python "$builders/build_feet_socks.py" -- \
  "$stage" "$stage/feet" "$assets"
"$blender" -b --python-exit-code 1 --python "$builders/bake_lush_hair_atlas.py" -- \
  "$assets/textures"
"$blender" -b --python-exit-code 1 --python "$builders/build_head_skin_hair.py" -- \
  "$assets" "$male" "$shared/mh_data" "$assets/textures" "$stage/head-preview.png"
"$blender" -b --python-exit-code 1 --python "$builders/build_draped_clothes.py" -- \
  --out "$assets" --male "$male" --fabrics "$shared/fabrics" \
  --poses "$assets/pose_matrices.json" --scratch "$stage/garments" \
  --transition-frames "$transition_frames" --supp-frames "$supplemental_frames" \
  --preview "$stage/garments-preview.png"

for file in pose_matrices.json mhr_v3_upper_delta.bin mhr_v3_feet_delta.bin mhr_v3_cull_mask.bin \
  mhr_v3_socks.glb mhr_v3_hair.glb mhr_v3_singlet.glb mhr_v3_trousers.glb \
  textures/hair_albedo_alpha.png textures/hair_normal.png \
  textures/mhr_v3_upper_normal.jpg textures/mhr_v3_skin_chromophore.jpg \
  textures/mhr_v3_aothick.jpg textures/mhr_v3_arm_normal.jpg \
  textures/sock_normal.jpg textures/sock_ao.jpg textures/sock_rough.jpg \
  textures/singlet_ao.jpg textures/singlet_nor.jpg textures/singlet_rough.jpg \
  textures/trousers_ao.jpg textures/trousers_nor.jpg textures/trousers_rough.jpg; do
  test -s "$assets/$file" || { echo "Missing build output $file" >&2; exit 1; }
done

node --input-type=module - "$assets/mhr_v3_singlet.glb" <<'NODE'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const glb = readFileSync(process.argv[2])
const model = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)))
assert.ok(model.meshes.some(mesh =>
  mesh.extras?.shoulderCap?.dataB64 &&
  mesh.primitives.every(primitive => Number.isInteger(primitive.attributes._CAP_ROW))
), 'The rebuilt singlet must include the fitted motion shoulder correction')
NODE

mkdir -p "$out"
cp -R "$assets/." "$out/"
echo "Built MHR-v3 assets into $out"
