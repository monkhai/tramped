# Athlete materials

[Inspect the cloth and arms in motion](../renders/material-study.mp4) · [Compare with the paintings](../renders/comparisons) · [See the athlete in the gym](../renders/before-after.mp4)

These three original studies were made with OpenAI image generation over orthographic guides from the Tramped rig. They supply surface detail for the [playable gymnast](../../studies/physics/visuals/athlete.js).

| Artwork | Views | Detail |
| --- | --- | --- |
| [Upper body](upper.png) | Front, side, back | Skin, singlet weave and small gathers |
| [Arms](arms.png) | Five views from the front to the back of the right arm | Deltoid contour, forearm tendons, wrist and knuckles |
| [Trousers](trousers.png) | Front, diagonal, side, back | Satin, seams and folds under tension |

The [pose paintings](../reference-turns/README.md) add eight views of each of ten body positions. Their angles and proportions vary slightly. A continuous turn uses one articulated model with fixed bone lengths. The face stays blank.

## What changes during a jump

- **Arms.** The [muscle shapes](../../studies/physics/visuals/muscles.js) travel with the upper arm and forearm. As the elbow bends, the biceps shorten toward the shoulder. The triceps, elbow crease and forearm change with them. The raised arms have a separate fit to keep the elbows centred when the palms turn forward.
- **Singlet.** The [jersey](../../studies/physics/visuals/singlet.js) spans the chest and shoulder blades. The fabric gathers at the waist at rest and pulls taut overhead. The [armhole trim](../../studies/physics/visuals/binding.js) follows distances measured along the surface in both stances. The print, body colour and binding remain editable in [the leotard material](../../pose/leotard.js).
- **Trousers.** Each leg has a [sewing pattern](../../studies/physics/visuals/drape.js) with four sets of folds for a relaxed leg, a straight leg with a pointed foot, a partial bend and a deep bend. The hip and knee blend these independently. A pike can have deep folds at the hip with the knee still straight. The broad folds change the mesh silhouette. Smaller folds, stitching and the direction of the sheen follow the same fabric coordinates.
- **Grip.** The palm, thumb and finger pads fit the actual shin surface in tuck and pike. The hands travel around the outside of the shins as they close and release. Short shadows fade in as the fingers approach the cloth.

The folds respond to joint angles. They have no free motion from air resistance or inertia. The physics engine still uses its own measuring rig. The comparison against [athlete-v1](https://github.com/monkhai/tramped/tree/athlete-v1) checks every 5 ms step of four demos, including the athlete's measured pose, flight, landings and bed motion.

## From painting to surface

1. The bake projects the mesh into each painted view and excludes points hidden by another limb. Both texture passes and the viewer use the same ordering for the two rear diagonals in the tuck painting.
2. The [arm pass](../../scripts/athlete/arms.mjs) projects the five arm views onto a continuous chart from shoulder to hand. The bake extracts local contrast inside each material and skips edges against the background. It also samples light visibility from 112 directions in each pose.
3. During a jump the renderer blends the baked shading using joint angles. The three closest poses supply fine detail. The weakest contribution fades to zero before the next pose enters the blend.

The following brightness check pools interior pixels across all 80 painted views and their 3D counterparts. Values are the 10th, 50th and 90th percentiles on a 0–255 scale. The check measures exposure only. Use the [matching views](../renders/reference-match.mp4) for silhouette, fabric and grip.

| Material | Painting | WebGL |
| --- | --- | --- |
| Skin | 125 / 165 / 197 | 120 / 166 / 198 |
| Silver trousers | 127 / 169 / 199 | 128 / 170 / 199 |
| Socks | 195 / 218 / 237 | 189 / 217 / 237 |
| Navy | 31 / 47 / 68 | 31 / 45 / 71 |
| Orange | 96 / 125 / 147 | 97 / 126 / 153 |

## Rebuild and inspect

Run `npm run bake` after changing the mesh, pose fittings or source art. Then run `npm run build` and `npm test`. The generated shading, texture and registration files live under `studies/physics/visuals/`. The game and viewer both include the assets they need.

With the [optional renderer](../../README.md#develop) installed, these commands export the ten sheets, check exposure and make a two-column review of the model and paintings.

```sh
node scripts/render-study.mjs --sheets design/renders/practice
node scripts/athlete/compare-light.mjs
node scripts/athlete/comparison.mjs --out design/renders/practice/panels
```

## Reproduce the comparisons

Use a separate checkout of the tagged build with its dependencies installed. Run the comparison scripts from the current checkout.

```sh
git worktree add --detach ../tramped-athlete-v1 athlete-v1
npm ci --prefix ../tramped-athlete-v1
node scripts/athlete/check-playback.mjs ../tramped-athlete-v1
node scripts/athlete/material-film.mjs ../tramped-athlete-v1
```

The close-up film renders both versions with a shared camera path. The arm pull, pike-to-tuck transition and grip release are slowed for inspection. Use `--stills` to render sample frames only.

For the three-column plates, export the old turntable frames first. The in-game comparison uses the same camera and simulation ticks for both versions.

```sh
(cd ../tramped-athlete-v1 && npm run turns && node scripts/render-motion.mjs)
node scripts/athlete/comparison.mjs --before ../tramped-athlete-v1/design/renders/frames
node scripts/render-motion.mjs
node scripts/athlete/compare-motion.mjs ../tramped-athlete-v1/design/renders/frames
```
