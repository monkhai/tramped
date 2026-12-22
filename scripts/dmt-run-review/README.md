# Double Mini entry study · LYR-125

The proposed change keeps the planted stride and the player's Jump timing. The runner opens the rear elbow and lets the arms drop before the final push. One knee drives up. The other heel stays back before the second knee comes through, the arms sweep wide and the feet reach ahead of the hips. The hands draw together overhead as the feet load the slope. This last redirection of the run into upward travel is the **block**.

## Inspect the two movements

Use a checkout with Git history through `ca82af0`, the reviewed run.

```sh
npm ci
node scripts/dmt-run-review/build.mjs /tmp/Tramped-Entry-Study.html
node --import ./engine/enable.mjs scripts/dmt-run-review/measure.mjs
```

Open the HTML file in a browser with WebGL 2. Both views use the same Mount replay, the same athlete and the same camera. The comparison is self-contained. Only the optional broadcast links go online.

- **Side** shows the last step and the ankle position at first contact. **Front ¾** shows the arm sweep. **Rear ¾** shows how the feet meet the incline. **Game** shows the normal follow camera.
- Use the slider or the left and right arrows to step through individual 5 ms simulation ticks. Try **Drive** at 581, **Gather** at 620, **Reach** at 657 and **Block** at 678. Keep stepping to 694 for the hands overhead.
- **1×** uses the normal game clock. **Fast** previews the run at 1.43×, the hurdle at 2× and the block and lift at 1.65×. These multipliers affect only this comparison. Neither route changes the stored replay or the time available to press Jump in the game.

## Movement references

I compared the last strides and first bed contact in three competition broadcasts of Mikhail Zalomin. The reproducible cues were the low arms before the push, the staggered rise of the knees, the wide arm circle, the forward reach of both feet and the late overhead finish.

- [Tokyo 2019 individual final, 11:55](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=715s) shows the last strides and the change in body angle as the feet reach the slope. [The rear replay at 12:13](https://www.youtube.com/watch?v=PlnQHYwuK_I&t=733s) makes the hand separation especially clear.
- [Tokyo 2019 team final, 6:07](https://www.youtube.com/watch?v=IwCt2HzkAa4&t=367s) shows the trailing leg coming through after the lead knee. The arms finish overhead during compression.
- [Baku 2018, 0:11](https://www.youtube.com/watch?v=z7tQmHSp74U&t=11s) gives a higher diagonal view of the feet coming forward together before the hands rise.

From the Tokyo footage, late steps are about 0.24 seconds apart and the hurdle lasts roughly 0.4 seconds. These estimates are approximate because the broadcasts have 25 frames per second and the near pad hides the exact contact instant. In this example the game takes about 0.34 seconds per full-speed step and 0.83 seconds from Jump to contact at 1×. The faster preview illustrates that difference. All joint curves and angles are authored for the existing Tramped athlete. The comparison contains only game renders.

## Measurements

These measurements come from the fitted 3D athlete in the default Mount replay. Positive knee height is above the hip. Ankle lead is the horizontal distance from hip to ankle.

| Measurement | Reviewed | Study |
| --- | ---: | ---: |
| Largest slip across five full-speed supports | 4.4 mm | 4.4 mm |
| Largest knee change per running tick | 6.44° | 6.44° |
| Lead knee height at tick 620 | −41.3 cm | +7.1 cm |
| Widest hand separation in the hurdle | 89.3 cm | 159.4 cm |
| Ankle lead at first contact | 6.2 cm | 42.8 cm |
| First bed contact | 678 | 678 |

The stride measurement subtracts the ankle motion from rolling over the curved sock. The last support is interrupted by Jump and excluded from the slip comparison.

## Implementation and checks

`web/dmt/stride.js` retains the step and sound clock. `entry.js` uses the current launch position, velocity and descent towards the slope to time the limb curves. It carries the last running pose into the hurdle and fades back to the original reach outside the takeoff window. The game controller decides whether and when the feet touch.

On the initial bed contact, `replay.js` exposes the simulation's existing vertical contact coordinate. `entry-contact.js` uses both fitted socks and the incline to place the athlete. The webbing under the feet moves together and blends back to the flexing sheet outside the stance. The display reads the spring grid without writing to it. The normal airborne pose, inertia, scoring, collision decisions and input clock are unchanged.

```sh
node --test web/dmt/stride.test.js
npm run dmt
npm run tumbling
npm test
npm run test:wasm
npm run check:release
npm run check:frames
```

The stride tests cover every Jump tick in the indicated window and check fitted soles near its start, middle and end. The release check compares the new height field against the archived physical body as well as comparing the original frame fields. The [browser frame check](../../engine/README.md#check-changes) compares 14 intentional approach and entry changes between the JavaScript and WebAssembly renderers. Exact archive comparisons resume at tick 713, before the first flight.
