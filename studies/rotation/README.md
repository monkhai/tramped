# Rotation lab

Run `npm ci` and `npm run rotation` at the repository root. Open `dist/rotation.html` offline or use [the site preview](http://127.0.0.1:5280/rotation.html) after `npm run build:site` and `npm run preview`. The two athletes use the same generic Tramped rig. Everything runs locally.

## Try one change at a time

Pick an example, adjust B and scrub the chart. **Use B as reference A** pins the current trial. The two timelines align at toe-off. Space plays or pauses. Left and right step 5 ms outside form controls. **Copy link** records both sets of inputs, time, measurement, view, zoom and playback speed. **CSV** exports both traces at simulation resolution.

| Example | What to change | What to compare |
| --- | --- | --- |
| [Takeoff](http://127.0.0.1:5280/rotation.html#id=takeoff) | Select Bed zoom. Pin B, then move the start of the first shape across toe-off. | Bed torque, launch momentum and centre-of-mass rise. An airborne movement cannot change the launch. |
| [Shape change](http://127.0.0.1:5280/rotation.html#id=shape) | Change the middle pose and transition duration. | Compare the speed during the change, the speed once settled and the angle gained by opening. |
| [Twist](http://127.0.0.1:5280/rotation.html#id=twist) | Pin B. Move the middle hold from 805 to 755 ms. | At 1.82 s both poses are pikes. Read tilt and flip speed, then try reversing the arm sweep. |
| [Fold depth](http://127.0.0.1:5280/rotation.html#id=depth) | Compare 100% and 80% of the pose angles on the fitted push. | Both takeoffs have identical momentum. The less folded body has higher transverse inertia. |

**Incoming bounce** provides three example entry states. A front arrival pairs forward momentum with a backwards lean. A back arrival reverses both. The sliders vary one input at a time around each example. These are prescribed boundary conditions for one bounce. There is no landing controller or automatic link to the next attempt.

In the [middle of a fold](http://127.0.0.1:5280/rotation.html#v=1&id=shape&plot=torsoRate&time=595), compare **Torso speed · side** with **Flip speed** above the chart. At 595 ms, B’s hip-to-shoulder line turns at 874°/s while the body frame turns at 534°/s. At 970 ms both read 579°/s. The torso trace measures the angle of the line projected onto the side camera, even in the 3D view. When that projection shrinks to a quarter of its length or less, the graph and CSV leave a gap.

## What is measured

**Data & method** separates three sources.

* **Game** measurements come from three actual [Timing replays](timing.mjs). Full charge on bounce five, zero offset from bed reversal, build 75%, window 160 ms, carry 4% and twist setting 4. Two half-twist taps start a continuous wrap. The table samples the controller’s somersault rate 450, 800 and 1,400 ms after toe-off. The game’s held pike and straight inputs give a ratio of about 1.17 before the twist.
* **Film** intervals are approximate projected motion in the [World Gymnastics men’s final](https://www.youtube.com/watch?v=TKDsaQGCKu8). Find the preceding straight jump and the first folded revolution. Mark comparable folded orientations a revolution apart, then opposite horizontal orientations during extension. Times below use local, zero-based frames at 50 Hz from the indicated cut. Repeated frames and motion blur limit precision. Allow about two frames per mark and up to four frames (80 ms) per interval.
* **Model** speeds are predictions for prescribed joint movements. A held pose in the game, a changing silhouette on camera and a simulated body axis are different observables. Their ratios help identify what to test. They do not establish a universal speed multiplier.

| Athlete and cut start | Previous toe-off | Contact | Toe-off | Return | Folded 360° | Extended 180° |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Wang Zisai](https://www.youtube.com/watch?v=TKDsaQGCKu8&t=497s) · 07:51 | 1397 | 1497 | 1512 | 1608 | 1523–1545 | 1554–1576 |
| [Yan Langyu](https://www.youtube.com/watch?v=TKDsaQGCKu8&t=968s) · 15:32 | 1881 | 1980 | 1995 | 2088 | 2006–2027 | 2035–2055 |

[The interval check](references.js) treats each interval as a steady planar rotation. Estimate the ratio of folded to extended rates as twice the extended interval divided by the folded interval. On Wang alone, choose the closest inertia ratio from 50–100% fold in steps of five percentage points. Then vary push start from 105 to 170 ms in 1 ms steps to match the folded interval. This gives 80% and 116 ms. These numbers describe one possible model input. Other combinations of arrival velocity, lean, inertia and timing could fit the same film.

For Yan, freeze those two parameters and use only his preceding flight time to estimate drop height, `g T² / 8`. The resulting model predicts 438 ms for the folded revolution (observed 420), 442 ms for the extended half (400), 283 ms on the bed (300) and 1,951 ms to return to launch height (1,860 to first touch on film). The air estimate differs by more than the marking uncertainty. Separately, if the observed folded interval is supplied too, the fitted ratio gives 424 ms for the extended interval. This last calculation tests only the ratio.

Two side views cannot resolve 3D twist speed, joint torques or athlete intent. The broadcast serves as a scale check. A stronger test would use synchronized views or measured 3D segments, plus bed forces.

## Mechanics and limitations

* [Contact](contact.js) integrates centre-of-mass velocity and the moment of the bed reaction about that centre. The single support point lies between heel and toe. For depression `d` in metres and depression rate `v` in m/s, the vertical force is `d (5350 + 5200 d²) max(0, 1 + 0.018 v)` N for positive depression. A horizontal spring and damper oppose drift with a force limited to 45% of the normal force. The coefficients are exploratory. We prescribe the leg and shoulder movement, so timing can change the work done. [Burke, Yeadon and Hiley](https://ojs.ub.uni-konstanz.de/cpa/article/download/6340/5709) used a more detailed torque-driven contact model. Their rotation-potential measure motivates our equal-height straight-flip estimate, `H_forward (2 vy/g) / (2π I_straight)`.
* [Body](body.js) uses the existing segment dimensions, mass fractions and joint transforms. The 17 segments total 70 kg. Each segment contributes a moving centroid and three local second-moment directions. We use these to compute the full inertia tensor `I` and the angular momentum `A` due to joint movement in the reference frame. The visible athlete and these calculations share a pose and a centre of mass.
* [Flight](solve.js) uses ballistic translation with gravity 9.81 m/s². With orientation `R` from the reference frame to the world, angular momentum about the centre of mass obeys `H = R (I ω + A)`. Each step solves for `ω` and advances a unit quaternion using a midpoint estimate. The world vector `H` is fixed in flight. Joint motion can do work even when angular momentum is conserved. See [Dullin and Tong](https://arxiv.org/abs/1510.08046) and [Yeadon on the contributions to tilt](https://pubmed.ncbi.nlm.nih.gov/8336353/).
* [Movements](motion.js) interpolate joint angles with smooth starts and stops. The first shape can begin while pushing. Later changes are timed from toe-off. Fold percentage interpolates between straight and the library pose. Tilt raises one arm while the other lowers. Tilt + wrap adds a symmetric pull-in and reopening. A twist amount or rate is never assigned. Sweep reversal swaps the sides.
* The frame readout uses `Rz(−flip) Rx(tilt) Ry(twist)`. The solver never integrates these angles directly. The dot marks the centre of mass. The dial tracks the reference frame, which can differ from the trunk as the spine bends. A large tilt makes individual flip and twist readings sensitive to axis choice. The lab flags this above 55°. The end time is the first estimated descending body contact with the unloaded bed. It does not determine a score.
* All runs assume a symmetric feet-first arrival, no aerodynamic drag, no muscle limits and no corrective feedback. The range of a slider is a study range. Some combinations produce implausible forces, speeds or poses. In particular, entry angle and push timing can be very sensitive in this open-loop bed model. These examples inform game design only.

## Reproduce the numbers

```sh
node studies/rotation/report.mjs > /tmp/rotation.json
node --test studies/rotation/*.test.mjs
node --import ./engine/enable.mjs --test studies/rotation/*.test.mjs
```

The JSON includes the marks, predictions, game rates, 9 arrivals, 120 takeoffs, 36 shape sequences and 96 arm experiments. A missing checkpoint means the first touch interrupted the sequence. Each entry varies lean at constant incoming momentum. The takeoff grid crosses five push times, six first-shape times and four shapes. Each transition trial returns to its original pose. The arm trials vary the shape, sweep, hold and wrapping action.

The interactive CSV uses metres, seconds, newtons, kg·m² and kg·m²/s. Time columns are in milliseconds. Forward momentum and chart torque are positive for a forward flip. CSV torque is the signed world z component, the opposite sign. Contact forces and torque are averages over the preceding step. Frames normally span 2.5 ms, with shorter steps at separation and return. The tests check impulse balance, the analytical tilted rigid-body solution, reconstructed angular momentum during a wrap, step refinement, symmetry and isolation of the second athlete’s observations.

After a site build, with `playwright-core` and the corresponding browser runtimes installed, run `node studies/rotation/check-browser.mjs` and `WEBKIT=1 node studies/rotation/check-browser.mjs`. These cover the hosted viewer and the offline joint view.
