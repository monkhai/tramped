# Double Mini rebound trial

[LYR-132](https://linear.app/lyr-software/issue/LYR-132/double-mini-tune-the-flat-bed-rebound-and-dismount-rotation) started with a deeper dip before the dismount. The first trial felt low and slow on both beds. **Worlds** now carries the hurdle into a faster block on the slope and a higher dismount off the flat bed. The run, green Jump window, first foot placement, scoring and landing mat are unchanged.

## Try the same pass

Build with `npm run build:site`, then `npm run preview`. Use the Double Mini card or open `/dmt/` for keyboard or `/dmt/touch.html` for touch. Select the curved bed icon beside the camera. **Watch dip** starts the same example 180 ms before the second contact at ¼ speed. Pause and drag to compare. **Play** starts a fresh attempt with the selected setting. Press Run, then Jump in the green and Lift before the second landing.

**Worlds** is the hosted trial default. Use `?bed=current`, `?bed=deep` or `?bed=worlds` to link a setting, and append `&contact=1` for the slow-motion study. The standalone file and native wrapper keep their existing default.

## What changed at normal speed

Both **Watch dip** buttons use the powered desktop example, a triple tuck half-out followed by a double pike half-out. **Watch pass** on touch retains its shorter introductory lesson. These are the times you see during normal play and the height gained above standing on each takeoff bed.

| Worlds | Slope contact | Mount height | Flat contact | Dip | Dismount height | Dismount flight |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [First trial](https://github.com/monkhai/tramped/commit/d815a7e18628a2e49a62cb516b6d898dd74c3f50) | 239 ms | 2.80 m | 301 ms | 53 cm | 2.23 m | 1.90 s |
| Revised | 153 ms | 3.36 m | 208 ms | 52 cm | 3.55 m | 1.91 s |

The flat bed reaches the bottom in 98 ms on screen. The extra height comes from greater upward speed. A 25% faster game clock from the first plant keeps the time available for the dismount close to the first trial. The example lands in Zone A within 1° of upright. A player can still open too late or miss the landing.

## Comparing the menu settings

The menu and graph use simulation time. Each step takes 5 ms of game time. The run and the two comparison settings advance 0.732026 game seconds per real second. Worlds advances 0.9150325 after the first plant. The bed phase includes the final unloaded sample. Flight runs from the first airborne frame to mat contact.

| Flat bed | Dip | Bottom | Bed phase | Deeper than 30 cm | Upward launch | Flight |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Current | 37 cm | 70 ms | 170 ms | 50 ms | 7.36 m/s | 1.59 s |
| Deeper | 53 cm | 100 ms | 220 ms | 110 ms | 7.37 m/s | 1.59 s |
| Worlds | 52 cm | 90 ms | 190 ms | 105 ms | 8.27 m/s | 1.75 s |

## What the broadcasts show

The original trial recorded these approximate presentation timestamps in seconds from each video's start. Contact runs from the first clear loading of the webbing to the last supported frame before the toes separate. The visible trough, lower leg and fixed frame help identify the bottom. The slow-motion replay was used only for posture.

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

- Worlds redirects more of the run into the block. The hurdle animation follows the flight arc all the way to contact. The 600 Hz solver uses a spring scale of 7.2 on the incline and 3.0 at the centre of the flat bed. Deeper uses 5.6 and 2.5 respectively. Both increase flat tension smoothly near the join and unsupported end for clearance. Tension stays fixed through unloading and is included in input rewind.
- Worlds follows the rising body as soon as it turns upwards. It releases on the first unloaded step near the resting plane, ignoring brief gaps while the sheet is deeply compressed. The original confirmation took four steps.
- The displayed contact patch follows the collision body with a correction for the sheet thickness. The socks stay planted, the knees bend about 20° and the shoulders reach about 171° by the bottom. The outer hooks move inward with the fabric as the springs extend.
- Worlds retains 99% of the calculated launch speed on the incline and 96% on the flat bed before horizontal transfer. The first trial retained 94.3% and 80%. Deeper keeps the original practice response.
- A charged dismount starts to turn as the legs extend. The example turns about 11° on the push and 709° in the air. A late command earns less turn on the bed. An uncharged jump gets none. The neutral rate keeps a full charge close to a single on the higher arcs. The opening cue allows for the time needed to unfold. Shape inertia, twist rates, opening controls and landing tolerances are unchanged.
- The graph is sampled from the running game. The zoom applies only during Watch dip. Real attempts vary with the impact, location, Lift timing and inputs.

Run `node --test web/dmt/flat-bed.test.js` and `node --import ./engine/enable.mjs --test web/dmt/flat-bed.test.js` for the two backends. The tests cover the original pass, contact geometry, edge clearance, energy, single through triple dismounts in both directions, replay, touch and delayed input. The legacy comparison remains available through `npm run check:release`.
