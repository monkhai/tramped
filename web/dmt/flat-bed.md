# Double Mini rebound and rotation

[LYR-132](https://linear.app/lyr-software/issue/LYR-132/double-mini-tune-the-flat-bed-rebound-and-dismount-rotation) covers both pushes in **Worlds**. The last build gained height but sped the clock up 25% as soon as the feet hit the incline. The gymnast folded almost immediately and had already turned 626° of a 720° double at the top. The revised example reaches the top at 372°, with the second somersault still to come.

## Try it

Run `npm run build:site` and `npm run preview`. Open `/dmt/` for keyboard or `/dmt/touch.html` for touch. Worlds is the web default. The standalone file and native wrapper still start on Current. Use `?bed=current`, `?bed=deep` or `?bed=worlds` to compare. Add `&contact=1` to start the flat-bed close-up.

- **Watch dip** in the bed menu starts 180 ms of game time before the second landing at ¼ speed. Pause and drag through compression. Look for the arm swing, feet rolling up off the sheet and the stretch before the pike.
- **Watch pass** on desktop shows a triple front tuck half-out into a double back pike half-out. Both close-ups use this pass. The touch lesson teaches a double front pike half-out followed by a straight dismount.
- **Play** uses the same simulation. Tap Jump in the green and Lift before returning to the flat bed. For the triple, use full charge. For a double pike half-out, try about ¾ charge, hold the pike through the top and tap the half twist on the cue. The [controls](README.md) cover keyboard timing.

## What changed in play

Measurements are for each version’s example at 1×. The revised example starts the second charge later and releases at 69%. Both run through ordinary inputs. Rise is measured from standing height above the takeoff bed. Turn is measured from upright at the first descending tick, including the turn earned on the bed.

| Powered example | Incline contact | Mount rise | Triple at apex | Flat contact | Dip | Dismount rise | Double at apex |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Previous build](https://github.com/monkhai/tramped/commit/9fefd73b386548bb72ae63b7897509060ec290f4) | 153 ms | 3.36 m | 713° | 208 ms | 52 cm | 3.55 m | 626° |
| Revised | 212 ms | 3.35 m | 574° | 260 ms | 53 cm | 3.60 m | 372° |

The two low points arrive after about 102 and 123 ms on screen. Peak somersault speed in the example drops from 833 to 547°/s on the triple and from 774 to 351°/s on the double. A stronger charge can still turn faster. The game deliberately keeps the high arcs and time to react. The dismount takes about 2.40 s on screen, longer than the roughly 1.2–1.5 s in the competition passes below. The useful comparison is **where each turn occurs in the flight**.

### Holding charge constant

For a direct comparison, take a straight mount, press Lift and charge an arrow on the descent. Release at full charge 60 ms of simulation time into the flat contact. Hold the pike through the apex without twisting. This isolates the physics from the example’s different inputs.

| At 1×, measured from toe-off | Previous build | Revised |
| --- | ---: | ---: |
| Hips fold past 85° | 87 ms | 301 ms |
| First inversion | 257–262 ms | 464–471 ms |
| Peak somersault speed | 774°/s | 508°/s |
| Rotation at the apex | 684–699° | 526–540° |

The ranges cover both directions across all 33 green Jump ticks. At full charge a sustained pike carries enough rotation for a triple. Opening or twisting earlier changes the result.

### Comparing bed settings

The bed menu reports simulation time. One step is 5 ms. All three settings advance 0.732026 simulation seconds per second of play throughout the pass. Contact includes the last unloaded sample. Flight runs from the first airborne tick to the landing.

| Flat bed | Dip | To bottom | On bed | Below 30 cm | Vertical launch | Flight |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Current | 37 cm | 70 ms | 170 ms | 50 ms | 7.36 m/s | 1.59 s |
| Deeper | 53 cm | 100 ms | 220 ms | 110 ms | 7.37 m/s | 1.59 s |
| Worlds | 53 cm | 90 ms | 190 ms | 105 ms | 8.35 m/s | 1.76 s |

## Championship references

The study sampled 42 World Championship recordings, including individual athlete clips, broadcasts and compilations. Some show the same pass. For timing, step through live footage from first visible loading to last support. Use the fixed rails to judge the trough. Use side replays for body position and fractions of flight only. The pads obscure the toes, and uploads can repeat frames. Allow at least one frame of uncertainty per boundary, typically 33–40 ms.

These are selected readable live sequences in seconds from the start of each recording.

| Recording | Incline load → release | Flat load → release | Mat |
| --- | ---: | ---: | ---: |
| [Tokyo 2019, Noah Orr](https://www.youtube.com/watch?v=gDLWnPLy_5Q&t=7s) | 7.32 → 7.56 | 8.88 → 9.12 | 10.33 |
| [Melissa Romeril](https://www.youtube.com/watch?v=I7EwiyFzNWU&t=7s) | 7.49 → 7.72 | 8.86 → 9.08 | 10.27 |
| [Lucia Calzetti](https://www.youtube.com/watch?v=biWlA5bmAO4&t=6s) | 6.84 → 7.08 | 8.30 → 8.54 | 9.88 |
| [Bethany Williamson](https://www.youtube.com/watch?v=Mkfxs0N6M5E&t=11s) | 11.07 → 11.30 | 12.51 → 12.74 | 13.95 |
| [Kalena Soehn](https://www.youtube.com/watch?v=g2nghEoc47Q&t=3s) | 3.40 → 3.66 | 4.86 → 5.10 | 6.29 |
| [Jordyn Miller-Burko](https://www.youtube.com/watch?v=rSBFbAwrkO4&t=1s) | 1.90 → 2.14 | 3.38 → 3.62 | 4.84 |
| [Tokyo team final](https://www.youtube.com/watch?v=IwCt2HzkAa4&t=370s) | ~370.32 → 370.56 | ~372.06 → 372.26 | 373.64 |
| [2026 men, TG Planet](https://www.youtube.com/watch?v=tTTTUj_Y6qY&t=15s) | 15.36 → 15.56 | 17.03 → 17.25 | — |

- **The push.** The [Tokyo final](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=719s) and [Sofia 2022 final](https://www.youtube.com/watch?v=NkD9WH_0sfM&t=13s) reach the bottom about 0.10–0.12 s after loading. The [Tokyo replay](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=737s) shows the arms overhead by the low point. Depth is much harder to judge. The [FIG apparatus dimensions](https://dutchgymnastics.nl/assets/Documenten/Vereisten/EN_Apparatus-Norms-comp..pdf#page=95) put the dismount end 70 cm above the floor. The 53 cm dip is a game setting. Footage alone cannot establish exact depth, force or spring stiffness.
- **The double.** In [Soehn’s side view](https://www.youtube.com/watch?v=g2nghEoc47Q&t=17s), the body extends into a slight arch before folding. Between release at 17.88 and landing at 20.30, the two inversions occur near 18.48 and 19.70, about ¼ and ¾ through the flight. Compare [Orr](https://www.youtube.com/watch?v=gDLWnPLy_5Q&t=19s), [Kim Beattie](https://www.youtube.com/watch?v=lqFMlH2z8YE&t=12s) and [Sofia qualifying](https://www.youtube.com/watch?v=8jw88T35bdE&t=19s). The game example inverts at about 26% and 69%.
- **The triple.** In the [2026 mount](https://www.youtube.com/watch?v=tTTTUj_Y6qY&t=15s), the athlete is still long at 15.65. Inversions near 15.82, 16.33 and 16.78 occupy the rise, apex and descent before the chest pitches forward into the next contact. The game example inverts at about 18%, 47% and 78%.

## Implementation and checks

- The run, Jump window and first plant stay fixed. The 600 Hz spring solver uses a scale of 5.6 on the incline and 3.0 at the flat centre. Tension increases near the join and far edge for clearance. It stays fixed through each stroke. Release follows the first unloaded step near rest, ignoring gaps deep in the dip.
- The soles follow the incline and roll over the webbing as the body rises. A charged arrow starts the turn during extension. The same impulse carries into flight. An uncharged rebound stays straight.
- Rotation follows the visible change of shape. A tuck takes 225 ms of simulation time, a pike 300 ms and opening 150 ms. The opening and half-out cues allow about 170 ms of player reaction time. The player can still miss the rotation or take a step.
- Run `node --test web/dmt/flat-bed.test.js` and repeat with `node --import ./engine/enable.mjs --test web/dmt/flat-bed.test.js`. The tests check contact, clearance, timing of inversions, interrupted shapes, delayed inputs and landings. After building, `node mobile/dmt/check-browser.mjs` drives touch and keyboard through the pass. `npm run check:frames` compares rendered frames across both engines.
