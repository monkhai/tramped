# Double Mini run-up review · LYR-125

The proposal keeps the existing Mount replay and changes how the athlete runs into the hurdle. Review the planted foot first, then the arm sweep on the last step.

## Watch the two runs

From a checkout with Git history through `b6ee1e0`, run the following at the repository root.

```sh
npm ci
node scripts/dmt-run-review/build.mjs /tmp/Tramped-run-review.html
node --import ./engine/enable.mjs scripts/dmt-run-review/measure.mjs
```

Open the generated HTML in a WebGL 2 browser. The file includes the full athlete, gym, two renderers and a shared input replay. It needs no server. The comparison camera and archived animation stay out of the playable game.

- **Close-up** follows the hips from the side. **Game view** uses the regular follow camera.
- Press Play, use the slider or move one 5 ms simulation tick with each arrow key. Playback at 1× uses the game's normal 0.732026 time scale. Use ¼× to study the feet.
- **Start** shows the lean over a planted foot. **Plant** shows the ankle rolling over the sock. Step through frames 307–350 for the heel lift and **Drive** for the opposing arm swing.
- **Hurdle** shows the lead knee rising as the arms sweep past the hips. Both athletes gather before the first bed **Contact** on frame 678.

## What changed

The original footstep clock determines every strike location. During support a two-bone leg solve holds the foot there, accounting for the rolling sole and slight pelvis rotation. The trailing heel folds higher before the knee comes through. The shoulders counter the hips, the hands close loosely and the torso leans farther during acceleration. At release, the current stride flows into the knee drive and both hands reopen. The ordinary two-foot entry takes over after 295 ms of simulation.

The gameplay controller, input window, speed, collision rig, bed, scoring and replay events are unchanged. Tumbling used to import this animation for its shorter approach. Its previous run-only path now lives in `web/tumbling/stride.js`, preserving the round-off timing and appearance.

## Measurements

These are measurements of the fitted display rig in the default Mount example. They describe animation quality, separate from gameplay physics.

| Measurement | Before | Proposed |
| --- | ---: | ---: |
| First support, horizontal travel | 103.2 mm | 1.1 mm |
| Largest slip across five complete full-speed supports | 33.4 mm | 4.4 mm |
| Largest change at either knee in one running tick | 16.32° | 6.44° |

For each support, the measurement script samples the ankle while the rolling sole is within 6 mm of the track. It subtracts the distance travelled by the rolling sock from the world-space ankle position, then reports the range of the resulting horizontal coordinates. The last support is interrupted by the hurdle and excluded from the full-speed comparison. The indicated window contains 33 possible release ticks at default settings.

## Regression checks

```sh
node --test web/dmt/stride.test.js
npm run build
npm test
npm run test:wasm
npm run check:release
npm run check:frames
```

The frame check requires [Playwright and Chromium](../../engine/README.md#check-changes). The six intentionally changed run and hurdle samples compare the WebAssembly and JavaScript paths. Archive comparisons resume at tick 620 before first contact. The stride tests check both knees, fitted hand geometry after a direct seek, foot placement, step sound timing and every release tick in the takeoff window.
