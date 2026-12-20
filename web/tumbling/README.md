# Power Tumbling practice

With Node 22.18 or newer, run these commands from the repository root.

```sh
npm ci
npm run tumbling
python3 -m http.server 5301 --bind 127.0.0.1 --directory web/tumbling
```

[Open the practice track](http://127.0.0.1:5301/) or open the generated `web/tumbling/index.html` directly in a WebGL 2 browser. The file contains the game, the gymnast, gym materials and sound generator.

## Compare the controls

1. Start in **Hold**. Hold **Space** for the approach and release in the green band, roughly 2.3 seconds after starting. The gymnast hurdles into a round-off.
2. Hold **←** for flics or **→** for whips before the feet touch. Keep holding the arrow to repeat. A tap on **Space** in the green band adds drive as the feet come down. The eighth arrow gives you a layout onto the landing mat.
3. Press **T** on the result screen to start **Tap** at the same hurdle. Press an arrow separately for each of the seven remaining skills. Your press selects the next skill and times the drive. Pressing early still selects a skill. A green underline on a completed slot marks a well-timed drive.
4. Press **T** again to compare another pass in Hold. **M** changes modes from a fresh start. **R** resets the current mode.

A flic is a back handspring. The hands bear weight, push away and the legs swing down toward the track. This last part is the **snapdown**. A whip is a low, fast backward somersault with no hand contact. These distinctions and the eight-skill structure follow [World Gymnastics’ element descriptions](https://www.gymnastics.sport/site/pages/disciplines/ele-tum.php) and the [tumbling rules in the FIG Code of Points](https://www.gymbc.org/media/1wbnaeax/fig-tra-cop-2025-2028.pdf#page=25).

## Add a high skill

| Input | In play |
| --- | --- |
| **F** | Tap before the next rebound for a layout. |
| **S** or **D** | Hold through takeoff for a tuck or pike. Release in the indicated opening window. |
| **↑** | Tap for each half twist during a salto. Tuck goes to puck while turning. Pike opens to straight. |
| **←** or **→** on descent | Choose the next flic or whip. A high skill becomes a transition if you land ready to rebound. Complete an even number of half turns to connect backwards. |
| **V** | Watch the full example with inputs for the selected mode. |
| **P** after the pass | Replay your run. Drag the slider or pause with Space and step with the arrows. The speed selector cycles through 1×, ½× and ¼×. |
| **C**, **A**, **H** | Cycle the camera, toggle sound or open the controls. |

The example goes round-off → flic → whip → full-twisting layout → whip → flic → whip → double tuck. It issues ordinary key events to the same controller as live play.

## How the experiment works

- The 10 m approach, 21 × 1.2 m track modules and 6 × 3 m mat are based on the [SPIETH apparatus catalogue](https://www.spieth-gymnastics.de/media/8e/3c/10/1713350465/2024_GymCatalog_Digital.pdf#page=17).
- The controller steps every 5 ms of simulation time and shares Double Mini's playback pace. Both modes use the same dynamics. Drive peaks 72 simulated milliseconds before the foot strike. The green band indicates the useful part of the timing curve.
- The round-off, flic and whip use authored joint curves with measured wrist and foot supports. Contact speed and timing affect distance, compression and the next impulse. A high salto uses ballistic travel, shape-dependent rotation, timed twists and measured contact. A missed connection can end in an articulated fall.
- The pass stays in one lane. The round-off and the final layout on an arrow are assisted. There is no forward continuation after an odd half twist and no competition judging. The impulse and timing constants are game tuning.

Run `node --test web/tumbling/pass.test.js` for the isolated checks or `npm test` for the repository suite.
