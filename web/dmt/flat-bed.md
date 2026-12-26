# Double Mini rebound and rotation

[LYR-132](https://linear.app/lyr-software/issue/LYR-132/double-mini-tune-the-flat-bed-rebound-and-dismount-rotation) tunes the **Worlds** setting. The run, hurdle, two rebounds and landing share one real-time clock. The gymnast rises with the bed before folding. A fully charged triple front pike half-out can lead into a quad back tuck.

## Try it

Run `npm run build:site` and `npm run preview`. Open `/dmt/` for keyboard or `/dmt/touch.html` for touch. Worlds is the web default. The standalone file and native wrapper still start on Current. Use `?bed=current`, `?bed=deep` or `?bed=worlds` to compare.

- **Watch dip** starts 180 ms before the second contact at ¼ speed. Pause and drag through compression. Look for the arms reaching overhead, the toes rolling up off the bed and the stretch before the tuck. Add `&contact=1` to open this view directly.
- **Watch pass** plays a triple pike half-out into the selected dismount. Choose a quad tuck, a triple pike with a half-in half-out or full-in, a full-in triple puck or a full-twisting single in puck. The URL option `&routine=quad`, `split`, `full`, `puck` or `single` sets the initial choice. Touch also offers a double pike lesson.
- **Play** uses the same controls as the example. Selecting a routine never chooses a skill for you. Follow the [timing guide](README.md#half-outs-from-the-incline) to set the flip, choose a shape and open. Earlier or later inputs change the result.

## What changed in play

At 1× the gymnast crosses the middle of the runway stripe at 2.78 s, down from 3.80 s in `f259017`. The quad example lands at 7.15 s. A full mount charge takes about half a second. The next charge takes 330 ms so the twisting thumb can move back to the direction button.

The spring’s change of direction starts the release clock on each bed. Compression and the first 60 ms of rebound preserve the charge. Over the next 180 ms the part above 72% fades smoothly, even if the feet have just left the bed. The available charge sets both the impulse and how tightly the gymnast can fold. An early release starts rotating over the planted feet sooner. The bed supplies the push automatically. Contact angle and the timing of the opening still affect the next flight.

| Worlds example | Dip | To bottom | Bed phase | Flight | Peak above bed | Turn at apex |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Triple front pike half-out | 37 cm | 75 ms | 155 ms | 1.65 s | 3.35 m | 566° of 1080° |
| Quad back tuck | 53 cm | 90 ms | 190 ms | 1.75 s | 3.55 m | 728° of 1440° |

The bed phase runs from first contact to the last supported sample. The first airborne sample includes another 5 ms. The flat bed stays at least 30 cm below rest for about 105 ms. All five examples use the same jump, mount and second contact.

The [Pamplona checkpoint](https://github.com/monkhai/tramped/tree/lyr-132-worlds-checkpoint) had the quad still tucked at 1260°. The example now releases Tuck 1.23 s into the dismount, 240 ms earlier. It carries the extended body through vertical before reaching for the mat. Scrub the example near frames 967 and 1370 to see both kick-outs. At 12 o’clock the ankles, hips and head line up, feet uppermost.

| Bed setting | Dip at second contact | To bottom | Bed phase | Time below 30 cm | Flight |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current | 37 cm | 70 ms | 170 ms | 50 ms | 1.59 s |
| Deeper | 53 cm | 100 ms | 220 ms | 110 ms | 1.59 s |
| Worlds | 53 cm | 90 ms | 190 ms | 105 ms | 1.75 s |

Each row uses that setting’s powered example in simulation time. Current and Deeper retain their slower playback and original skills. Depth and airtime vary with approach timing and landing position. The game trades a shorter contact and longer flight than the sampled competition passes for responsive controls and time to make decisions.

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
- **The double.** In [Soehn’s side view](https://www.youtube.com/watch?v=g2nghEoc47Q&t=17s), the body extends into a slight arch before folding. Between release at 17.88 and landing at 20.30, the two inversions occur near 18.48 and 19.70, about ¼ and ¾ through the flight. Compare [Orr](https://www.youtube.com/watch?v=gDLWnPLy_5Q&t=19s), [Kim Beattie](https://www.youtube.com/watch?v=lqFMlH2z8YE&t=12s) and [Sofia qualifying](https://www.youtube.com/watch?v=8jw88T35bdE&t=19s). The double pike lesson inverts at about 25% and 67%.
- **The triple.** In the [2026 mount](https://www.youtube.com/watch?v=tTTTUj_Y6qY&t=15s), the athlete is still long at 15.65. Inversions near 15.82, 16.33 and 16.78 occupy the rise, apex and descent before the chest pitches forward into the next contact. The triple pike example inverts at about 20%, 48% and 78%.

### Rotation through a change of shape

In [Ruben Padilla’s pike](https://www.youtube.com/watch?v=NkD9WH_0sfM&t=82s), the arms and hips are still travelling after the feet leave the bed. The legs extend through the last inversion. [Austin Nacey’s quad](https://www.youtube.com/watch?v=nRMTzjyYKPc&t=130s) builds speed quickly once he gets compact and stays tucked much later. The game keeps the earlier kick-out so a player can open before the final vertical. [Mikhail Zalomin’s slow replay](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=734s) shows the legs lengthening while the arms are still wrapped. Compare [Tomas Minc](https://www.youtube.com/watch?v=NkD9WH_0sfM&t=125s) and [Aleksandr Odintsov](https://www.youtube.com/watch?v=6EQSqx1fi3Q&t=27s) for other takeoffs.

These comparisons guide the order and relative timing of the movements. The speeds below come from the game at 1×, using the same inputs as the [first automatic rebound build](https://github.com/monkhai/tramped/commit/a0345ab430355d633b973b6a646bb615a2915523). Each pair shows the previous and current somersault speed in degrees per second.

| Skill | 100 ms into flight | Fully folded | Last airborne sample |
| --- | ---: | ---: | ---: |
| Triple pike half-out | 356 → 331 | 777 → 775 | 250 → 319 |
| Quad tuck | 504 → 449 | 938 → 934 | 250 → 362 |

The first part of the fold contributes less speed. A quarter of the transition now interpolates the effective moment of inertia at fixed angular momentum. The rest follows the existing joint timing. On an extended kick-out the final arm reach removes 77% of the speed difference between that line and the open pose. The remaining spin goes into the next contact and affects balance.

## Implementation and checks

- The approach distance, green band and first plant stay fixed in simulation space. The 600 Hz spring solver uses a scale of 5.6 on the incline and 3.0 at the flat centre. Tension increases near the join and far edge for clearance. It stays fixed through each stroke. Release follows the first unloaded step near rest, ignoring gaps deep in the dip.
- The soles follow the incline and roll over the webbing as the body rises. A charged arrow starts the turn during extension. The same impulse carries into flight. An uncharged rebound stays straight.
- Rotation follows the visible change of shape. A tuck takes 225 ms of simulation time, a pike 300 ms and opening 150 ms. On a strong pike mount or untwisted tuck dismount, the gymnast extends first and slows further as the arms reach. During a pike half-out, the legs can prepare for contact while the upper body finishes the twist. The landing check still measures the actual rotation and twist.
- Worlds saves a fresh direction release or shape press up to 230 ms before contact. A twist tap only switches to the next flight in the last 80 ms of a return. The incoming skill must still land feet first and finish its twist. The result records the shape and somersault position of each half turn so a full-in and a half-in half-out score distinct descriptions.
- At 200 Hz the closest tick can have only a fraction of a normal step left before a collision. Live play and replay share that short travel between the last two visual intervals and interpolate between samples. Inputs, contact points, scoring and playback events stay on the physics clock.

Run `node --test web/dmt/*.test.js mobile/dmt/*.test.mjs` and repeat with `node --import ./engine/enable.mjs --test web/dmt/*.test.js mobile/dmt/*.test.mjs`. These cover the spring, clearance, rig continuity, skill timing, failed attempts and replay. After building, `node mobile/dmt/check-browser.mjs` plays all five connections on touch and keyboard. `npm run check:frames` compares rendered frames across engines.
