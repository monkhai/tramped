# Athlete materials

These two original studies were made with OpenAI image generation over orthographic guides from the Tramped rig. They supply fine surface detail to the [playable gymnast](../../studies/physics/visuals/athlete.js).

| Artwork | Views | Use |
| --- | --- | --- |
| [Upper body](upper.png) | Front, side, back | Skin, tendons, singlet weave and small gathers |
| [Trousers](trousers.png) | Front, diagonal, side, back | Knit, seams and folds under tension |

The [pose paintings](../reference-turns/README.md) add eight views of each of ten body positions. Their angles are approximate. For a continuous turn the camera travels around one articulated 3D model. The face stays blank. The kit colours and printed sweep are editable in [the leotard material](../../pose/leotard.js).

## From painting to mesh

1. The rig stores a reference position for each vertex with the arms spread 9°. The overhead armhole has a second fitting with the arms raised. Both follow the moving triangles.
2. The bake measures each painted outline, projects the matching mesh into that view and excludes points hidden by another limb. The two rear diagonals in the tuck painting occupy the opposite columns from the other sheets. The viewer and both texture passes share the same ordering.
3. The bake extracts local contrast within each material. It skips edges against the background and keeps the garment colours separate. It also samples occlusion from 112 directions in each pose and adds contact shadows where body parts nearly touch.
4. During a jump the renderer blends the baked shading using joint angles. The three most relevant poses supply the wrinkle detail. The weakest contribution fades out as another takes its place. The shoulder, fingers, knees and socks also change shape in 3D.

The physics engine continues to use its own measuring rig. The visual corrections do not change score thresholds, jump height, collisions or rotational speed.

Run `node scripts/athlete/check-playback.mjs /path/to/earlier` from the current checkout to compare the measured poses, flight, landings and bed motion in four demos at every 5 ms step. Use a checkout of `0d6e9c9` for the earlier version.

## Rebuild and inspect

From the repository root, run `npm run bake` after changing the mesh, pose fittings or source art. Then run `npm run build` and `npm test`. The generated shading, texture and registration files live under `studies/physics/visuals/`. Both standalone pages include the assets they need.

With the [optional renderer](../../README.md#develop) installed, these commands export the ten comparison sheets and check the brightness of each material.

```sh
node scripts/render-study.mjs --sheets design/renders/practice
node scripts/athlete/compare-light.mjs
```

The diagnostic pools interior pixels across all views and reports the 10th, 50th and 90th percentiles. It measures exposure. Judge anatomy, grip, fabric and camera alignment in the [comparisons](../renders/comparisons) and [motion clips](../renders/motion).

To make a two-column review with the current model and the art, run `node scripts/athlete/comparison.mjs --out design/renders/practice/panels`. For a three-column review add `--before /path/to/earlier/design/renders/frames` using the frames exported by `npm run turns` in a checkout of `0d6e9c9`. Each figure is scaled uniformly to keep its proportions.

The [before-and-after film](../renders/before-after.mp4) pairs the same three Free Play recordings with the earlier and current artwork, lighting and gym. Both cameras follow the athlete at the same angles and playback speeds. To reproduce it, use a disposable checkout of `0d6e9c9` and copy the current `studies/physics/render-study.js` into the same location there so the close camera matches. Run `node scripts/render-motion.mjs` in both checkouts. In the current checkout run `node scripts/athlete/compare-motion.mjs /path/to/earlier/design/renders/frames`.
