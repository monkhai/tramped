# Double Mini practice

The hosted game starts with **Worlds**. The gymnast stretches up with the rising bed before folding into a flip. Open the curved bed icon beside the camera to compare settings or watch the flat bed at quarter speed. The [trial notes](flat-bed.md) compare both contacts and the flight with World Championship footage.

Build from the repository root with Node 22.18 or later.

```sh
npm ci
npm run dmt
npm run play
```

[Play Double Mini](http://127.0.0.1:5280/dmt/). The generated `web/dmt/index.html` also opens offline in a WebGL 2 browser. It includes the gymnast, gym, original apparatus and sounds. The build reads the same poses and saved Transition Studio clips as Free Play.

## First pass

1. Tap **Run**. The button stays in place and becomes **Jump**. Tap it again as the gymnast crosses the green stripe on the runway. That takes about 2.8 seconds on Worlds and 3.8 on Current or Deeper. Two separate presses of **Space** also work.
2. Hold **→** through the hurdle. Let go when your feet hit the incline. With no shape key held, a full charge near the middle of the green band gives you a single front layout.
3. The bed powers each rebound automatically. For a straight dismount, leave the controls alone and aim for the red target, Zone A. An extra **Lift** tap adds no height.

**Watch pass** uses ordinary inputs. In Worlds the selector changes the example dismount. Your own run is always free play. Both browser layouts share the Trampoline control row. The [iPhone review build](../../mobile/dmt/README.md) also has a double pike lesson.

## Trampoline flight trial

[Play Trial](http://127.0.0.1:5280/dmt/?bed=worlds&lab=twist) · [Watch a triple tuck Rudy out into a quad tuck](http://127.0.0.1:5280/dmt/?bed=worlds&lab=twist&routine=rudy&watch=1)

Trial uses Trampoline’s 0.732× clock for the entire pass, including the run and replay. Worlds stays at 1×. Both use the same chest setup, charge window and automatic rebound. Switch between **Trial** and **Worlds** in the bed menu between passes. The normal Double Mini link still opens Worlds.

- **Mount.** A full-charge layout rotates a little slower than in Trampoline. The incline gives a quicker twist than the dismount. A double layout with 4½ twists and a triple tuck Rudy out are both possible. For the Rudy, hold **F**, add **S** early, tap **↑** three times, release **S** during the twist and then release **F**.
- **Triple pike half-out.** Hold **D** directly or follow **Watch pass**. Hold **F** through takeoff, add **D** early, then tap **↑** as you start the last half flip. Release **D** just before or during the tap, then let go of **F**. A closed pike builds up to the flat bed’s pike multiplier over 300 ms of game time.
- **Dismount.** The flat bed supports a deeper tuck. Holding **S** through the first three flips leaves enough rotation for a quad tuck. Pike and layout give less rotation. Twisting takes more of the available flip speed on this bed.
- **Both flights.** **S** and **D** open to a straight twist. Hold **A** to twist in puck. Release **D** or **S** onto held **F** to extend while continuing to flip. Tap **↑** to twist. A fresh straight twist takes 100 ms to prepare, even when the hips are already opening. Let go of **F** to prepare for landing. Press **H** for the sound control.

The trial computes how much of the takeoff can go into flipping on each 5 ms step. Vertical speed, the hip and knee angles, time spent folded and the actual twist rate all contribute. Changing folds draws on the leg drive left from the same takeoff. The incline also tracks the peak flip speed gained above layout. A twist out of a fast fold uses more of that drive than a twist from layout. The coefficients in [flight-load.js](flight-load.js) are gameplay parameters. The solver never checks a skill name or a target number of turns. [Trial tests](twist-trial.test.js) exercise the timing limits using ordinary inputs.

Trial adds 0.75% to the available flip drive on mount and dismount. The actual speed still depends on the shape and takeoff. Redirecting the extra speed from a held mount pike costs some flip speed during a twist. The turn rate stays the same.

A high kick-out sheds the extra speed of the fold over the extension, up to 300 ms from pike or 225 ms from tuck. Less flight time means less carry. After a half-out, the landing brake can overlap the arm recovery as the feet approach upright near contact. A full brake still takes 150 ms and leaves 1.25% of the flip speed at its start.

Trial saves use `settings.rotationVersion` 9. Versions 3 through 8 retain their original flight rules and recorded clock. The controls below describe regular Worlds.

## Half-outs from the incline

1. In Worlds, start the run and hold **→**. Jump on the runway stripe and hold **D** during the hurdle. Let go of **→** as the feet load the incline. Keep holding **D**.
2. For a triple front pike half-out, tap **↑** and release **D** just after two somersaults, while the feet are still rising. The legs take time to extend. In replay, check that the body is straight when the feet point up at 12 o’clock.
3. During the half-out, hold **→** again. The gymnast now faces the other way, so **→** gives a back flip. Let go of **→** when the feet load the flat bed. Hold the shape for your dismount.

| Dismount | Shape | Twist taps |
| --- | --- | --- |
| Quad tuck | Hold **S** and release after three somersaults | None |
| Triple pike half-in half-out | Hold **D** until the second tap | Tap **↑** on the flat bed and again during the last somersault |
| Full-in triple pike | Hold **D** through the twist and pike, then release to open | Tap **↑** twice around takeoff |
| Full-in triple puck | Hold **S** through the twist and tuck, then release to open | Tap **↑** twice around takeoff |

For a **full puck** with one somersault, start charging later and release at about 38%. Use the same tuck and two taps as the full-in triple. At about 76% you can get a double.

Live play shows your inputs, charge and rotation. The direction key shows how much charge you have built, then keeps the committed value through push-off. In Worlds you can use the whole charge during compression and the first part of the rebound. The available amount tapers as you leave the bed. Opening earlier costs rotation. Waiting too long can carry the gymnast past upright.

The top-right tally lists skills completed in the current pass and clears when you restart.

| Key | Action |
| --- | --- |
| Space | Press once to run and again to jump. The bed handles each rebound. Press after a result to start a new run. |
| ← or → | Hold for 500 ms to charge the mount, or 330 ms for a dismount connected from a Worlds mount. Release as the bed loads. Worlds can save a release up to 230 ms before contact. A release earlier in the hurdle gives no rotation. |
| S, D, F | Tuck, pike and layout. A held layout rotates faster than a neutral straight jump. Release the shape to open. |
| ↑ or Shift + ↑ | Tap in flight for a half twist or hold Shift for a quarter twist with straight arms. Worlds also queues taps on the bed. Tuck goes to puck. Pike opens to straight. |
| C | Cycle Follow, Side and High. High shows foot placement during compression. |
| R | Reset the pass. |
| A, H | Toggle the optional synthesized sounds or show the controls. Sound starts off. |
| V, P | Watch the example from the start screen or review a finished attempt. |
| Replay | Space pauses and plays. ← and → move one 5 ms simulation tick. Drag the slider, change view, or play at 1×, ½× or ¼×. Esc exits. The time display uses real seconds at normal playback speed. |

## Share an attempt

In the browser, press **H** or tap **Pause** as soon as you see a shift. Choose **Download JSONL** to save through that moment, including the controls held just before pausing. After a landing or miss, choose **Save JSONL** beside **Replay**. The download icon in your own replay saves the original attempt. Save before you reset or retry, then attach the file to your message. The game never uploads it.

The browser also records `mountFrame` rows during the hurdle and mount. Each row pairs the displayed time (`shownMs`) with the nearest simulation tick (`at`). Compare the body anchor and joint positions in millimetres (x forward, y up) with their positions in canvas pixels (x right, y down). The camera values 0, 1 and 2 mean Follow, Side and High. These positions come from the live view so you can check whether the body or the camera moved.

The first line has the settings, arena, control layout and, when available, the build revision. Worlds saves its rotation model in `settings.rotationVersion`. Keep the header and the `type` field on each input so older files replay with their original rotation rates. Each subsequent line is one JSON object. Times are in game milliseconds. The input rows preserve the order of presses, releases and cancellations within each 5 ms tick. Rejected presses appear separately as `ignored`.

For each direction release, compare the held `chargePct` with `effectiveChargePct` and check `canRelease`. Use `contact`, `rebound` and `takeoff` to locate the release in the bed stroke. New saves record automatic rebound in `settings.auto`. Each `takeoff` row reports whether the bed was powered. Older files without `auto` replay with manual Lift. Compare the half twist and shape release with the hip and knee angles at the last `inversion` of each flight. A completed file ends with `result`. A partial file ends with `paused` and the held keys.

To reconstruct the recorded portion, use `visitPass` and `frame` from `replay.js` with the same build, body meter and transition clips.

```js
const rows=text.trimEnd().split('\n').map(JSON.parse)
const inputs=rows.filter(row=>row.type==='input')
const frames=[]
visitPass(rows[0].settings,meter,inputs,clips,(game,at)=>{
  frames.push(frame(game))
  return at<rows.at(-1).at
})
```

## Reading a landing

The landing zone is where the feet first touch. A step can carry the athlete outside that zone. The result reports the number of recovery steps, total distance from the original stance and how far the flip was short of or past upright. Forward and back follow the athlete. The arrow follows the screen. In replay, look for the incoming horizontal and downward speeds at touchdown and the distance after each footfall.

In the Mount example, open the dismount a little earlier to see a backward catch, or later to carry forward. Landing at the same tilt with a different approach or residual spin can change the result.

## Physics and limits

Double Mini shares Free Play’s 200 Hz input clock, max stats, arrow impulse, drag and gravity. It has its own somersault model. A charged arrow sets angular momentum once per flight. Relative inertia comes from the rig in each held shape, sampled without yaw. In Worlds the tuck, pike, opening and twist have distinct timings. The flip speed follows the visible fold, including when you change shape partway through. Adding a half twist extends the turn without stacking somersault impulses. Opening slows the flip.

The incline redirects part of the run into vertical bed load. The arms sweep up through compression and the toes follow the sheet past its resting height. The same spring solver runs on a shorter, narrower mesh with open ends, diagonal corner ties and three substeps per tick. A passive bounce returns less energy than a powered one. The location of the feet, lean, spin and incoming velocity influence the next flight. The controller never steers toward a target angle or a landing zone.

On the mat, the open gymnast reaches the feet slightly into the direction of travel. At touchdown the game measures the centre of mass, rotational inertia and foot position on the posed rig. Translational and rotational energy set knee compression and mat depth. Angular momentum about the support point determines how the athlete tips, with braking limited by friction and how far pressure can move under the sole.

After compression the game estimates where a foot must land to arrest motion. It uses a simplified [capture point model from Pratt and Tedrake](https://groups.csail.mit.edu/robotics-center/public_papers/Pratt05.pdf#page=13), with `x + vx / sqrt(g / h)` evaluated at the estimated height of the crouch. Each swing takes time, each new foot strike dissipates energy, and balance is checked again. The gymnast can take up to three recovery steps before falling. Bringing the trailing foot alongside does not count. The pose solver places both feet individually, rolls the socks against the surface and adjusts the hips to keep the mass over the simulated trajectory.

The approach, bed response, spin, friction, reaction times and step limits are game tuning. They have not been calibrated against a particular athlete or apparatus. Travel stays on the centre line. Practice allows straight jumps and omits competition scoring.

## Apparatus dimensions

The game and home poster share a model of the [Eurotramp Double-Minitramp Ultimate 23200](https://www.eurotramp.com/en/products/ultimate-dmt-6x6/). The open frame measures 3.50 × 1.90 m. The [parts list](https://www.eurotramp.com/en/products/ultimate-dmt-6x6/spare-parts/) specifies 32 mm foam covers, 6 mm nylon bands, 98 standard springs and four larger corner springs. The model uses the product photographs and [assembly drawings](https://www.eurotramp.com/en/products/ultimate-dmt-6x6/downloads/) to estimate pivot locations, bends, fabric spacing and cover shapes.

Eurotramp lists a 2.92 × 0.92 m replacement bed. [FIG TRA 2, pp. 95–99](https://www.gymfed.cz/data/prilohy/001/432/P%C5%99%C3%ADloha%C4%8D1_en_FIGApparatusNorms2023.pdf#page=95) measures 2.85 m along the bed between the outer edges of the two 13 cm red bands. The model splits the 7 cm difference evenly between the two white hems. The first red band still starts at `x = 0`, 45 cm above the floor. The 39 cm centre zone begins 90 cm along the incline. The flat bed sits at 70 cm. The hems, spring hooks and end cables follow the simulated bed without extending the playable area.

The 20 × 1 m runway, two side mats and 6 × 3 m landing area follow the [competition layout](https://gymaid.com/wp-content/uploads/2025/04/DMT-competition-layout.pdf). Pass types and mat markings follow the [2025–2028 Trampoline Code of Points](https://www.gymbc.org/media/1wbnaeax/fig-tra-cop-2025-2028.pdf#page=39).

## Rendering

Double Mini shares the fitted athlete, fabric, lighting and pose references with Free Play. The fitted mesh is display-only. The unmodified measuring rig supplies inertia and collision geometry. The running and landing controllers retain independent knees, ankles and arms. During recovery, the rendered socks use the exact sole profile that the landing solver measured.

A held pose shares its deformed mesh across frames. Changing one arm leaves the trouser buffers alone. The renderer reuses packed normals, limits the drawing buffer to three million pixels, and stops drawing once the landing settles. The offline build embeds only the gameplay maps and shading data. The reference gallery and videos stay out of the bundle.

## Checks

Run `node --test web/dmt/*.test.js` for the DMT checks or `npm test` for the whole project. The tests measure the frame, bed and suspension through compression and recovery, compare shared timing with Free Play, exercise half-outs and linked twists, vary display rates, cover early and late hurdles, check the front floor guard, verify live and recorded passes, and measure foot contact, balance and recovery through each landing. Rebuild with `npm run dmt` after editing source or saved clips.
