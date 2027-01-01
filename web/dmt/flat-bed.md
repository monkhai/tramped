# Double Mini rebound and rotation

[LYR-204](https://linear.app/lyr-software/issue/LYR-204/physics-v2) makes the Worlds bed and the final flight tuning from [LYR-132](https://linear.app/lyr-software/issue/LYR-132/physics-tuning) standard across Double Mini.

## Try it

Run `npm run build:site` and `npm run preview`. Open `/dmt/` or `/dmt/touch.html` and select **Watch pass**. Choose **Flat bed · ¼×** or open `/dmt/?contact=1` to see the last descent, compression, rebound and dismount.

At 0.85× the gymnast crosses the middle of the runway stripe after 3.27 seconds. The quad example lands after 8.40 seconds. The measurements below use simulation time. The mount takes 500 ms of charging and the dismount takes 330 ms.

The spring’s change of direction starts the release clock on each bed. Compression and the first 60 ms of rebound preserve the charge. Over the next 180 ms the part above 72% fades smoothly across toe-off, and a charge carried off the bed stays releasable for a 100 ms post-takeoff grace window. Releasing past that window or starting a fresh charge in midair produces no rotation. The available charge sets both the impulse and how tightly the gymnast can fold. An early release starts rotating over the planted feet sooner. The bed supplies the push automatically. Contact angle and the timing of the opening still affect the next flight.

| Example | Dip | To bottom | Bed phase | Flight | Peak above bed | Turn at apex |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Triple front pike half-out | 37 cm | 75 ms | 155 ms | 1.65 s | 3.35 m | 562° of 1080° |
| Quad back tuck | 52 cm | 90 ms | 185 ms | 1.75 s | 3.52 m | 710° of 1440° |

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

The example mount starts in layout and folds into pike. The quad dismount enters tuck directly. The two skills have different takeoff impulses and opening times. See the [flight tests](flight.test.js) for the supported inputs.

## Implementation and checks

- The approach distance, green band and first plant stay fixed in simulation space. The 600 Hz spring solver uses a scale of 5.6 on the incline and 3.0 at the flat centre. Tension increases near the join and far edge for clearance. It stays fixed through each stroke. Release follows the first unloaded step near rest, ignoring gaps deep in the dip.
- The soles follow the incline and roll over the webbing as the body rises. A charged arrow starts the turn during extension. The same impulse carries into flight. An uncharged rebound stays straight.
- The shared flight controller handles twists, the temporary layout boost and the opening brake. The landing check measures actual rotation and twist.
- The game saves a fresh direction release or shape press up to 230 ms before contact. A twist tap only switches to the next flight in the last 80 ms of a return. The incoming skill must still land feet first and finish its twist. The result records the shape and somersault position of each half turn so a full-in and a half-in half-out score distinct descriptions.
- At 200 Hz the closest tick can have only a fraction of a normal step left before a collision. Live play and replay share that short travel between the last two visual intervals and interpolate between samples. Inputs, contact points, scoring and playback events stay on the physics clock.

Run `node --test web/dmt/*.test.js mobile/dmt/*.test.mjs` and repeat with `node --import ./engine/enable.mjs --test web/dmt/*.test.js mobile/dmt/*.test.mjs`. These cover the spring, clearance, rig continuity, skill timing, failed attempts and replay. After building, `node mobile/dmt/check-browser.mjs` plays all four example connections on touch and keyboard. `npm run check:frames` compares rendered frames across engines.
