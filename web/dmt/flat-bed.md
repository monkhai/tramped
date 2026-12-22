# Double Mini flat bed trial

[LYR-132](https://linear.app/lyr-software/issue/LYR-132/double-mini-tune-the-flat-bed-rebound-and-dismount-rotation) covers the return to the horizontal bed before dismount. The runway, hurdle, inclined bed, first flight, scoring and mat are unchanged.

## Try the same pass

Build with `npm run build:site`, then `npm run preview`. Use the Double Mini card or open `/dmt/` for keyboard or `/dmt/touch.html` for touch. Select the curved bed icon beside the camera. **Watch dip** starts the same example 180 ms before the second contact at ¼ speed. Pause and drag to compare. **Play** starts a fresh attempt with the selected setting. Press Run, then Jump in the green and Lift before the second landing.

| Example pass | Dip | Bottom | Bed phase | Below 30 cm | Upward launch | Flight |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Current | 37 cm | 70 ms | 170 ms | 50 ms | 7.36 m/s | 1.59 s |
| Deeper | 53 cm | 100 ms | 220 ms | 110 ms | 7.37 m/s | 1.59 s |
| Worlds | 53 cm | 100 ms | 220 ms | 110 ms | 6.36 m/s | 1.39 s |

The table measures the powered desktop example, a triple tuck half-out followed by a double pike half-out. Both **Watch dip** buttons use this pass. **Watch pass** on touch retains its shorter introductory lesson. Durations use the game's 5 ms ticks. The bed phase includes the confirmation of separation, about 20 ms after the last supporting impulse in this example. Flight runs from the first airborne frame to mat contact. Normal play advances 0.732026 simulation seconds per wall second. The 220 ms bed phase is about 300 ms on screen at normal play speed.

**Worlds** is the hosted trial default. Use `?bed=current`, `?bed=deep` or `?bed=worlds` to link a setting, and append `&contact=1` for the slow-motion study. The standalone file and native wrapper keep their existing default. Production is separate from this branch.

## What the broadcasts show

I stepped through normal-speed passes using the player presentation timestamps. These are approximate readings in seconds from each video's start. Judge contact by the first clear loading of the webbing and the last supported frame before the toes separate. Use the visible trough, lower leg and fixed frame together for the bottom. The slow-motion replay was useful for posture only.

| Recording | First load | Deepest | Toe-off | Mat |
| --- | ---: | ---: | ---: | ---: |
| [Tokyo 2019 individual final](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=718s) | 719.40–.44 | 719.52 | 719.60–.64 | ~721.00 |
| [Tokyo 2019 team final](https://www.youtube.com/watch?v=IwCt2HzkAa4&t=371s) | 372.04–.08 | 372.16 | 372.24–.28 | ~373.64 |
| [Sofia 2022 men's final, pass 1](https://www.youtube.com/watch?v=NkD9WH_0sfM&t=12s) | 13.31–.35 | 13.41–.45 | 13.55–.58 | ~14.90 |
| [Sofia 2022, pass 2](https://www.youtube.com/watch?v=NkD9WH_0sfM&t=22s) | 23.42–.46 | 23.56 | 23.66–.69 | ~25.03 |
| [Sofia 2022, near the end strip](https://www.youtube.com/watch?v=NkD9WH_0sfM&t=55s) | ~56.22 | 56.32–.36 | 56.42–.46 | Outside the crop |

The first two are World Gymnastics broadcasts. The third source is an edited compilation of the Sofia broadcast. Each boundary has at least one frame of uncertainty (40 ms in Tokyo and about 33 ms in the Sofia upload, including repeated frames). The camera and pads hide parts of the feet. Four readable double dismounts give about 1.3–1.4 s in the air. Dividing 720° by that duration gives a rough 510–550°/s for the skill. Some of the turn happens while the bed is rising. That estimate does not isolate twisting around the long axis.

The [FIG apparatus dimensions, TRA 2 §2.3](https://dutchgymnastics.nl/assets/Documenten/Vereisten/EN_Apparatus-Norms-comp..pdf#page=95) place the unloaded dismount end 70 cm above the floor. In the Tokyo team shot the trough reaches roughly three quarters of that apparent gap. Perspective, foot occlusion and the leading edge of the mat make this a broad visual check, roughly 40–60 cm. The 53 cm setting is an experimental choice. Video cannot establish spring stiffness, impact force or athlete mass. The [second view in Tokyo](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=737s) shows the arms overhead near maximum compression.

## How the trial works

- The 600 Hz spring solver selects an effective tension once at the foot plant. The central scale is 2.5, down from 5.6. It increases smoothly near the join and unsupported end for clearance. Tension stays fixed through unloading and is included in input rewind.
- The displayed contact patch follows the collision body with a correction for the sheet thickness. The socks stay planted, the knees bend about 20° and the shoulders reach about 171° by the bottom. The outer hooks move inward with the fabric as the springs extend.
- Deeper keeps the original speed retention and spin timing. Worlds retains 0.80 of the calculated launch speed before horizontal transfer, compared with 0.929. It ramps the player's signed rotation into the rebound as the legs extend. The example turns about 16° on the push and another 699° in the air. A late command gets less turn on the bed. An uncharged jump gets none. The same inertia, twist rates, opening controls and landing tolerances apply throughout.
- The graph is sampled from the running game. The zoom applies only during Watch dip. Real attempts vary with the impact, location, Lift timing and inputs.

Run `node --test web/dmt/flat-bed.test.js` and `node --import ./engine/enable.mjs --test web/dmt/flat-bed.test.js` for the two backends. The tests cover the original pass, contact geometry, edge clearance, energy, single through triple dismounts in both directions, replay, touch and delayed input. The legacy comparison remains available through `npm run check:release`.
