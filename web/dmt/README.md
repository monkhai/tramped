# Double Mini practice

Double Mini uses one [bed and flight model](flat-bed.md) on the web, offline and in ranked play. The 0.85× clock applies to the approach, both flights and normal replay. Choose **Flat bed · ¼×** beside Watch pass to study the rebound.

Build from the repository root with Node 22.18 or later.

```sh
npm ci
npm run dmt
npm run play
```

[Play Double Mini](http://127.0.0.1:5280/dmt/). The generated `web/dmt/index.html` also opens offline in a WebGL 2 browser. It includes the gymnast, gym, original apparatus and sounds. The build reads the same poses and saved Transition Studio clips as Free Play.

## First pass

1. Tap **Run**. The button stays in place and becomes **Jump**. Tap it again as the gymnast crosses the green stripe on the runway. That takes about 3.3 seconds. Two separate presses of **Space** also work.
2. Hold **→** through the hurdle. Let go when your feet hit the incline. With no shape key held, a full charge near the middle of the green band gives you a single front layout.
3. The bed powers each rebound automatically. For a straight dismount, leave the controls alone and aim for the red target, Zone A.

The **Follow** camera tracks the pass during play and replays. **Watch pass** uses ordinary inputs. The example selector leaves your own pass unchanged. Both browser layouts share the Trampoline control row. The [iPhone review build](../../mobile/dmt/README.md) also has a double pike lesson.

## Half-outs from the incline

[Watch a triple tuck Rudy out into a quad tuck](http://127.0.0.1:5280/dmt/?routine=rudy&watch=1)

- **Triple pike half-out.** Hold **D** directly or follow **Watch pass**. Hold **F** through takeoff, add **D** early, then tap **↑** after two flips. Release **D** during the tap and then let go of **F**.
- **Triple tuck Rudy out.** Hold **F**, add **S** early, tap **↑** three times, release **S** during the twist and then release **F**.
- **Dismount.** The flat bed supports a deeper tuck. Hold **S** through three flips and release during the fourth to open for the quad.
- **Both flights.** **D** and **S** extend into a straight twist. A fresh straight twist has 100 ms of preparation even if the hips are opening. Use **A** to toggle sound.

During a half-out, hold **→** again. The gymnast now faces the other way, so **→** gives a back flip. Release the direction when the feet load the flat bed.

| Dismount | Shape | Twist taps |
| --- | --- | --- |
| Quad tuck | Hold **S** and release after three somersaults | None |
| Triple pike half-in half-out | Hold **D** until the second tap | Tap **↑** on the flat bed and again during the last somersault |
| Full-in triple pike | Hold **D** through the twist and pike, then release to open | Tap **↑** twice around takeoff |


Live play shows your inputs, charge and rotation. The direction key shows how much charge you have built, then keeps the committed value through push-off. You can use the whole charge during compression and the first part of the rebound. The available amount tapers as you leave the bed. Opening earlier costs rotation. Waiting too long can carry the gymnast past upright.

The top-right tally lists skills completed in the current pass and clears when you restart.

| Key | Action |
| --- | --- |
| Space | Press once to run and again to jump. The bed handles each rebound. Press after a result to start a new run. |
| ← or → | Hold for 500 ms to charge the mount, or 330 ms for a dismount connected from a mount. Release as the bed loads (or within a 100 ms grace right after takeoff). The game can save a release up to 230 ms before contact. Releasing earlier in the hurdle or later in midair gives no rotation. |
| S, D, F | Tuck, pike and layout. A held layout rotates faster than a neutral straight jump. Release the shape to open. |
| ↑ or Shift + ↑ | Tap in flight for a half twist or hold Shift for a quarter twist with straight arms. Taps on the bed queue turns for takeoff. Tuck and pike open to straight. |
| − or + | Change zoom from 0.7× to 2× during a pass or replay. Scrolling over the picture also works. Click the value to reset to 1×. |
| R | Reset the pass. |
| A, H | Toggle the optional synthesized sounds or show the controls. Sound starts off. |
| V, P | Watch the example from the start screen or review a finished attempt. |
| Replay | Space pauses and plays. ← and → move one 5 ms simulation tick. Drag the slider or play at 1×, ½× or ¼×. Esc exits. The time display uses real seconds at normal playback speed. |

## Share an attempt

In the browser, press **H** or tap **Pause** as soon as you see a shift. Choose **Download JSONL** to save through that moment, including the controls held just before pausing. After a landing or miss, choose **Save JSONL** beside **Replay**. The download icon in your own replay saves the original attempt. Save before you reset or retry, then attach the file to your message. The game never uploads it.

The browser also records `mountFrame` rows during the hurdle and mount. Each row pairs the displayed time (`shownMs`) with the nearest simulation tick (`at`). Compare the body anchor and joint positions in millimetres (x forward, y up) with their positions in canvas pixels (x right, y down). New recordings use camera 0 (Follow). Older recordings may use 1 (Side), 2 (High) or 3 (Front). These positions come from the live view so you can check whether the body or the camera moved.

The first line has the settings, arena, control layout and, when available, the build revision. The current game replays files with `settings.rotationVersion` 12. Use the original build to replay any earlier file. Keep the header and the `type` field on each input. Each subsequent line is one JSON object. Times are in game milliseconds. The input rows preserve the order of presses, releases and cancellations within each 5 ms tick. Rejected presses appear separately as `ignored`.

For each direction release, compare the held `chargePct` with `effectiveChargePct` and check `canRelease`. Use `contact`, `rebound` and `takeoff` to locate the release in the bed stroke. New saves record automatic rebound in `settings.auto`. Each `takeoff` row reports whether the bed was powered. Compare the half twist and shape release with the hip and knee angles at the last `inversion` of each flight. A completed file ends with `result`. A partial file ends with `paused` and the held keys.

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

Double Mini shares Trampoline’s 200 Hz simulation, [twist timing and opening brake](../twist-flight.js). The [takeoff](air.js) scales the charged shape impulse and base twist rate to **91% on mount and spotter** and **95% on dismount**. A fresh straight twist briefly accelerates the flip. Releasing **F** while twisting lets the flip continue through the last twist. Once the body opens, it keeps 20% of its current flip speed. A twist during an extension starts from the flip speed reached at the tap. The [flight tests](flight.test.js) use ordinary inputs to check which skills fit.

The incline redirects part of the run into vertical bed load. The arms sweep up through compression and the toes follow the sheet past its resting height. The same spring solver runs on a shorter, narrower mesh with open ends, diagonal corner ties and three substeps per tick. The location of the feet, lean, spin and incoming velocity influence the next flight. The controller never steers toward a target angle or a landing zone.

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
