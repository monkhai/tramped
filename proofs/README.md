# Trampoline contact jitter · LYR-118

The gymnast could move up while the simulated body was still falling. Holding Space in High Bounce reproduced that motion on **30 of 30 consecutive landings**. On the same sample sequence the correction leaves **zero reversals larger than 10 mm**.

The fix is shared by Free Play in the browser and the iOS Metal game. Both use the [same scene](../web/scene.js), [contact geometry](../web/visuals/contact.js) and [frame sampler](../web/visuals/spring-frame.js). Double Mini has a separate inclined 10 × 4 bed integrated at 600 Hz. Tumbling uses a track. Their presentation and the older Release mode have their own regression comparisons.

## Reproduce the fault

Start Free Play, hold Space continuously and keep the camera still. The strongest example in this run is on the sixth return to the bed. A display can skip the exact step or show it twice. The [browser test](../engine/frame-check.mjs) drives a deterministic animation clock, injects Space and reads the centre of the rendered athlete from the actual offline page. It selects the same High Bounce settings in the archive.

| Wall-clock sample expressed in simulation ticks | Prior centre above rest bed | Corrected centre |
| --- | ---: | ---: |
| 2700 | 0.09285 m | 0.09386 m |
| 2701 | 0.48057 m | 0.10745 m |
| Change | **+387.72 mm** | **+13.59 mm** |

The rigid body rose 15.01 mm between solver states 2700 and 2701. A single grid point rose 669.4 mm. The new display samples one tick behind the animation clock, so the two columns above compare equal frame times. The separate replay below compares identical solver states without the display buffer.

## What produced the jump

The simulation has a 70 kg athlete and 60 independently moving 0.41 kg bed patches. Contact can unload a patch while the surrounding springs are still pulling hard. The old scene used the resulting cloth height to raise the whole gymnast, even when the patch carried no normal impulse. The abrupt change is present with perfectly regular 5 ms steps. It does not require a dropped frame.

[The witness](witness.mjs) copies the state immediately before tick 890, including node orientations, velocities, inertia and the active collision form. Node 35 starts at world height 0.2281658 m with vertical velocity −6.9509022 m/s. Its vertical force is +8,303.1591 N, including +4,088.0256 N from the deep spring term. The measured normal impulse is zero. The [solver](../engine/springs.hpp) applies the following one-axis update in this case.

    v₁ = (v₀ + F Δt / m) (1 − 0.1 Δt)
    Δy = v₁ Δt

This gives +94.2600 m/s and about 471.3 mm of upward movement. The rigid body rose just 1.278 mm. Replaying that single interval with one change at a time isolates the mechanism.

| Same initial state | Node 35 travel |
| --- | ---: |
| Original | +471.30 mm |
| Disable athlete contacts for this step | +471.30 mm |
| Set contact restitution to zero | +471.30 mm |
| Remove the deep spring term | +222.15 mm |
| Four equal substeps within the same 5 ms | +71.86 mm |

The substep experiment was motivated by [Small Steps in Physics Simulation](https://mmacklin.com/smallsteps.pdf). That paper studies XPBD, a different solver. In a separate whole-run experiment, four substeps changed the first four takeoff ticks from 139, 507, 923, 1363 to 136, 495, 912, 1350. The fourth peak changed from 4.53 m to 4.82 m. That would retune the game. The shipping change keeps the existing forces, contact rules, scoring, takeoff, height and input replay. **Raw patches can still move sharply.** Any future change to the physics itself needs a separate gameplay comparison.

## What changed on screen

1. **Reconstruct one sheet.** Let `y` be the bottom of the collision shape relative to rest. The displayed contact level is `L(y) = y` for nonnegative y and `y / (1 − 0.20y)` below the bed. This gives a smooth change of depth in the smaller visual frame. For horizontal landings the renderer uses the uncompressed reach of the appropriate ellipsoid. A change to the solver's load radius can no longer appear as body lift.
2. **Constrain the loaded area.** Each patch has squared radial distance `r²` from a flat central region. Its upper limit is `L / (1 + r²)`. The allowed interval extends down by `max(0, L + 0.20)`. [Constraint projection](https://matthias-research.github.io/pages/publications/posBasedDyn.pdf) here runs on a display copy. The centre is pinned once L reaches −0.20 m. At −0.76 m or deeper, no raw node can change the displayed grid for that pose. Above +0.60 m, the sheet can ring freely, subject to the existing floor limit.
3. **Use the actual point of support.** A low point can jump from toe to heel while the foot rolls. Compute the maximum required lift over the two sock meshes on the actual triangles, plus the head, trunk and limb supports. Measure the remaining clearance against that same geometry. A late opening tuck can still have air under the socks after the collision shape reaches the sheet. A seat drop uses the same sheet for the pelvis and planted hands.
4. **Follow the stroke.** Compression controls the knee bend and arm reach. Unloading starts from the lowest observed point. A brief separation during coasting no longer demands a full overhead swing. The gymnast prepares for a flat landing on approach so the hands do not swing through the bed and lever the body upward.
5. **Keep the visible pose through a seat drop.** When a pike opens near the bed, the collision shape can reach the toes while the legs are still raised. A [short preview](../web/visuals/spring-frame.js) on an independent copy checks which support the controller would accept during the rest of the 100 ms opening. It runs once when opening a descending pike near contact. Only the visual reach uses this forecast. A late fold continues across touchdown, and the [seated support](../web/visuals/seat.js) checks the gap under the pelvis before planting the palms. The seated scoring pose can outlive the visible recovery. Resolve the recovery before storing either end of an animation interval.
6. **Show a single instant.** Interpolate the adjacent fixed states together, including the bed, visible pose, shortest rotation arc and camera height. Input, landing decisions and scoring continue on the live simulation clock. Reset discards history, input replay retains immutable samples and a crash uses the fall controller.

The timing scheme follows [Fix Your Timestep!](https://gafferongames.com/post/fix_your_timestep/) and the [Godot physics interpolation guide](https://docs.godotengine.org/en/stable/tutorials/physics/interpolation/physics_interpolation_introduction.html). The browser uses [animation timestamps](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame). A [requested display rate on iOS](https://developer.apple.com/documentation/quartzcore/cadisplaylink/preferredframeraterange) can vary. At steady speed, step size h and remainder r, the rendered time is `t − h + r`. At the default 0.732026× speed this puts the display 6.83 ms behind the continuous time target. Compared with showing the most recent discrete tick, the extra age varies from 0 to 6.83 ms, averaging 3.42 ms for uniform sample phases. This is a visual latency tradeoff. It does not establish physical input-to-screen latency.

## Regression evidence

[The replay](../engine/contact-check.mjs) uses the archived scene and the current scene with the same geometry, saved clips and solver samples. It omits texture decoding, furniture and GPU submission. It measures the fitted athlete's vertical centre on adjacent steps during contact, near the bed and at liftoff. A wrong-way step exceeds 10 mm and has the opposite sign from the rigid body's displacement. The 10 mm cutoff is a regression threshold chosen for this test.

| Sequence | Adjacent samples | Largest step before → after, mm | Wrong-way steps before → after |
| --- | ---: | ---: | ---: |
| 30 powered returns, excluding initial drop | 2,136 | 387.72 → 58.49 | 205 → 0 |
| Seat to feet | 401 | 298.33 → 68.95 | 16 → 0 |
| Back and pullover | 483 | 310.84 → 43.50 | 10 → 0 |
| Stomach | 389 | 352.45 → 49.33 | 19 → 0 |
| Triple tuck | 319 | 274.02 → 62.00 | 16 → 0 |
| Linked twists | 674 | 387.72 → 58.49 | 48 → 0 |
| Timed tuck boost | 573 | 757.49 → 69.64 | 79 → 0 |
| Coasting | 2,092 | 250.20 → 39.68 | 70 → 0 |

### Between ticks

The first interpolation pass had a defect that sampling whole ticks missed. At the return to feet after a seat drop, the final air pose had already straightened. The first buffered sample of the next step could reuse a seated scoring pose. The two representations of the same instant at tick 1698 differed by 878 mm. This finding was on the development branch. The archived sixth-landing example above is a separate defect.

The extended test renders the end of one interval and the start of the next at the same time. Both the athlete centre and bed depth agreed to within one micrometre at all 3,866 joins. Across 19,520 one-millisecond intervals near the bed in the eight sequences, the largest centre movement was 15.17 mm and the largest movement against the simulated body was 2.07 mm. The browser test also presses and releases the real pike binding and samples either side of tick 1698 in the built page. The native test reads the torso transform at the same transition.

### Input timing

The first sweep tests 64 pike timings near touchdown. Half press D before tick 965 and release it before each tick from 1280 through 1311. The others press D before each tick from 1272 through 1303 and release before 1320. The first contact was seated 57 times and feet first seven times. Ten attempts subsequently missed. All 88,907 sampled ticks agreed with the archived controller on the fields listed below. The largest full step was 93.15 mm, the largest half-step was 46.68 mm, and the largest movement against the body was 2.54 mm. No shared endpoint differed by a micrometre or more.

The optional sweep presses the flip arrow 20 ms into the second return and releases it 5, 10, …, 750 ms later. It runs both directions on the base spring and High Bounce presets. The 600 attempts include 365 misses. The motion bounds apply to the 235 accepted landings. Across 709,274 ticks the archived and current controllers agreed on phase, stage, jump count, support, horizontal and vertical position, vertical velocity, angle, spin and peak. The replay also checks each new landing result.

| Support | Accepted | Largest step | Largest wrong-way movement | Largest joint step sampled |
| --- | ---: | ---: | ---: | ---: |
| Feet | 52 | 48.48 mm | <0.01 mm | 12.67° |
| Stomach | 92 | 71.76 mm | 0.02 mm | 4.13° |
| Back | 91 | 74.68 mm | 0.09 mm | 2.73° |

The flight test runs 30 wall seconds at each of 12 fixed rates from 25 to 480 Hz and one variable cadence. It compares centre travel against the smooth gravity parabola at the corresponding sample time, with the half-step velocity correction for semi-implicit Euler. It excludes apexes, bed contact and shape-dependent fitting by using the free-flight coordinate above 1 m with speed above 3 m/s. At 60 Hz the root-mean-square travel error fell from 14.47 to 0.02 mm. At 120 Hz it fell from 12.13 to 0.01 mm. At 240 Hz repeated positions fell from 1,279 to zero across 3,273 intervals. These are controlled sampling experiments, independent of the GPU's sustained frame rate.

The iOS Release test drives the packed JavaScriptCore program and reads actual [Metal input buffers](../mobile/render-check.mm) every 2.5 ms across the sixth landing. The largest half-step movements were 15.0 mm at the bed centre and 21.1 mm at the torso transform. The bed moved 4.03 mm at the half-step that used to reuse the previous pose. With pike releases at ticks 1280 and 1295, the largest torso movements were 37.51 and 39.10 mm per half-step respectively. At the return to feet after the seat drop the largest torso movement was 3.29 mm per 0.5 ms.

In a separate 90 s Simulator exercise, 2 of 5,400 submission intervals exceeded 24 ms, both in the first 120 intervals. That is a single run on the host Mac. Device presentation and touch latency need physical-device measurements.

## Vertical jolts in the side view

After the contact fix in `470ce26`, holding Space still made the gymnast move **down on screen while rising in the gym**. During ascent the old camera began to match the gymnast's vertical speed while the visible span at the target expanded from 4.22 to 5.26 m. That zoom pulled the gymnast back towards the screen centre. When the zoom stopped, the camera kept matching his speed, making him look stationary while the gym continued to move.

In a pair of live Chromium recordings the canvas stayed at 1,350 × 747 and the largest gap between animation frames was 16.8 ms. The measurements below use the fitted centre projected through the actual WebGL view and projection matrices. Pixel distances are scaled to a common canvas height of 1,080 px. Each reversal is the largest displacement against the direction of travel between any two samples on the same half of a jump.

| Measured with Space held | `470ce26` | Updated camera |
| --- | ---: | ---: |
| Complete jumps with a reversal over 1 px | 9 of 9 | 0 of 9 |
| Worst reversal while rising | 23.09 px | 0.00 px |
| Sixth jump, continuous time within 0.1 px of the position at the apex | 1.37 s | 0.08 s |
| Largest change in vertical speed of a fixed point on the back wall | 1.60 px/frame² | 0.57 px/frame² |

The [side camera](../web/visuals/camera.js) now uses the interpolated physical centre above the unloaded bed. This signal continues through contact. On the regular landscape view the camera holds a 5.24 m span at the target, so the bed looks slightly smaller at contact. The camera stays still below 0.60 m. Between 0.60 and 3.20 m the tracking speed follows a smoothstep from zero to 92% of the gymnast's vertical speed. Integrating that curve gives continuous first and second derivatives at both joins. The other views adjust their span for aspect ratio and manual zoom.

Body and seat landings need extra tilt to clear the front pad. The approach drives two successive smoothing stages once per simulation tick. The input history includes both stages, and the renderer samples their output at the same fraction as the pose. A missed pike used to change the angle by 39.21° on one tick. The largest step during the same replay is now 0.34°. Straight jumps keep a fixed angle throughout.

The [camera tests](../web/camera.test.js) cover a sweep of heights, close views, a missed pike, a seat drop, a triple tuck and repeated or skipped draws. The [browser test](../engine/frame-check.mjs) checks the offline game at 40 points on jump seven. The [native test](../mobile/render-check.mm) projects the torso using the actual Metal input buffers at the same times in both orientations.

## Proof boundary

[contact.py](contact.py) reads the JavaScript functions through Node and parses their arithmetic syntax, including Three.js interpolation and the bed's private Hermite sampler. Each obligation first checks that its assumptions are satisfiable, then asks Z3 for a counterexample using exact real arithmetic. Only an unsatisfiable negation passes. Unsupported syntax, timeouts and unknown results fail the check.

- The depth map preserves order and cannot amplify displacement. For a hull at or above the world floor, the displayed level stays above the visual floor.
- The projection is nonexpansive in raw height for fixed bounds and weight. In the loaded centre, two arbitrary raw samples cannot reverse or enlarge a rising hull's movement. Interchanging the samples covers descent. The proof assumes the two centre rows and bracketing columns fall within the flat region. Near the outer rails the sampler also sees fixed virtual nodes.
- Hermite segments stay between their endpoints. Two constant row spans followed by a constant cross span preserve the common contact level. Triangle interpolation is bounded and both halves agree along the diagonal. The maximum over support points cannot change by more than the largest change of any candidate. This last fact follows by induction from the two-point lemma.
- Placement is planted at zero effective gap and does not penetrate its computed support. The proof also covers the full upright clearance correction, fixed 220° arm sweep, interpolation bounds, time identity and the force witness.
- At any two fractions of a loaded interval the centre follows the direction of the hull, even with unrelated patch heights. At the shared endpoint of adjacent loaded intervals the centre levels agree. These claims concern the central sheet. The full character and camera are tested separately.
- For a free-flight segment with the same endpoints and gravity 9.8 m/s², the distance between the interpolated chord and the corresponding parabola is `g h² u (1 − u) / 2`. At 5 ms it reaches at most 0.030625 mm, with equality exactly halfway through the step. This bound isolates interpolation and excludes accumulated integration error, contact forces and the display buffer's time offset.
- For an ordinary side view at a 5.24 m span, any rise `d` of the physical centre moves the camera target by between zero and `0.92 d`. At least `0.08 d` of the rise remains visible relative to the target. With fixed pitch, a point in the centre plane at height `q` relative to the target projects to `D q / (D² + P² − P q)` times a positive lens scale, where `D = 10.4` m and `P = 1.74` m. The projection increases strictly over the proved range of offsets for centre heights from −1.3525 to 7.1655 m. Reversing the endpoints gives the descending case. This covers the physical centre, with no body-drop tilt. Pose adjustments and the final mesh are checked by replay.

These are conditional scalar proofs. They do not certify the entire coupled solver, arbitrary user inputs, all mesh vertices through time, floating-point rounding, device scheduling or human perception. The witness uses the measured single-axis equation and the support reduction uses an explicit maximum lemma. JavaScript, WebAssembly, native replay and WebGL tests cover implementation behavior separately.

## Run locally

Use a full clone with revision `d342b22` for release comparisons. The iOS build reads art from the current checkout. Install root dependencies with `npm ci`. The proof dependencies are development-only.

```sh
python3 -m venv /tmp/tramped-contact-proof
. /tmp/tramped-contact-proof/bin/activate
python3 -m pip install -r proofs/requirements.txt
node proofs/witness.mjs
npm run proof:contact
npm run check:contact -- --sweep
npm run check:release
npm test
npm run test:wasm
```

Rebuild the three pages and run [the offline Chromium comparison](../engine/README.md#check-changes) with Playwright installed. On macOS run [the native tests](../mobile/README.md#checks) to compare the JavaScriptCore reference with the packed Metal code and inspect the sixth landing at 45 half-step samples. A physical iPhone is needed to measure actual frame presentation.
