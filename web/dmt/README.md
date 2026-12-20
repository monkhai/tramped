# Double Mini practice

Build from the repository root with Node 22.18 or later.

```sh
npm ci
npm run dmt
python3 -m http.server 5297 --bind 127.0.0.1 --directory web/dmt
```

[Play locally](http://127.0.0.1:5297/). The generated `web/dmt/index.html` also opens offline in a WebGL 2 browser. It includes the gymnast, gym, original apparatus and sounds. The build reads the same poses and saved Transition Studio clips as Free Play.

## First pass

1. Select **Mount**. Hold **Space** for the approach. Release as the marker enters the green band, about 3.8 seconds after you start.
2. Hold **→** through the hurdle. Let go when your feet hit the incline. With no shape key held, a full charge near the middle of the green band gives you a single front layout.
3. Hold **Space** again before your feet return to the flat section. Let the rebound carry you onto the landing mat. Try landing in the red target, Zone A.

Choose **Spotter** to start with a straight flight from the slope. Charge your first flip as you descend onto the flat section. Perform the skill above the flat bed, land on it again and dismount. **Watch pass** demonstrates a tucked triple half-out from the incline in Mount mode and a piked double half-out above the flat bed in Spotter mode. Both examples send ordinary key presses to the game.

## Half-outs from the incline

The left gauge shows the hurdle window. The right gauge shows how much flip charge you have and which way it will turn. You can charge during the run. Keep holding the arrow through the hurdle until the flip gauge turns green.

1. In **Mount**, release a fully charged **→** on the incline. For a piked double, hold **D**. For a tucked triple, hold **S**. You can hold the shape before releasing the arrow.
2. Tap **↑** when the green **2× pike** or **3× tuck** prompt appears. For a triple, keep holding through the earlier double prompt. Release the shape while the half twist is in progress to stay open.
3. Hold **Space** before the flat bed. Charge another arrow on the way down if you want to flip off the end.

The prompt uses your current angular speed and remaining flight time. It gives you about 170 ms to react. You can ignore it and choose your own opening.

| Key | Action |
| --- | --- |
| Space | Hold to run, release to hurdle. Hold again before a flat contact to drive the rebound. Hold after a result to start a new run. |
| ← or → | Charge the flip for about half a simulation second. Release on the bed or during the rise. An early release during the hurdle gives no rotation. |
| S, D, F | Tuck, pike and layout. A held layout rotates faster than a neutral straight jump. Release the shape to open. |
| ↑ | Tap once per half twist. Tuck goes to puck. Pike opens to straight. |
| C | Cycle Follow, Side and High. High shows foot placement during compression. |
| M, R | Change pass type or reset. |
| A, H | Toggle the optional synthesized sounds or show the controls. Sound starts off. |
| V, P | Watch the example from the start screen or review a finished attempt. |
| Replay | Space pauses and plays. ← and → move one 5 ms simulation tick. Drag the slider, change view, or play at 1×, ½× or ¼×. Esc exits. The time display uses real seconds at normal playback speed. |

## Reading a landing

The landing zone is where the feet first touch. A step can carry the athlete outside that zone. The result reports the number of recovery steps, total distance from the original stance and how far the flip was short of or past upright. Forward and back follow the athlete. The arrow follows the screen. In replay, look for the incoming horizontal and downward speeds at touchdown and the distance after each footfall.

In the Mount example, open the dismount a little earlier to see a backward catch, or later to carry forward. Landing at the same tilt with a different approach or residual spin can change the result.

## Physics and limits

Double Mini shares Free Play’s 200 Hz input clock, max stats, arrow impulse, pose timing, twist timing, drag and gravity. It has its own somersault model. A charged arrow sets angular momentum once per flight. Relative inertia comes from the rig in each held shape, sampled without yaw. The flip speed blends between those rates as you change shape. Adding a half twist extends the turn without stacking somersault impulses. Opening slows the flip.

The incline redirects part of the run into vertical bed load. The arms sweep up through compression and the toes follow the sheet past its resting height. The same spring solver runs on a shorter, narrower mesh with open ends, diagonal corner ties and three substeps per tick. A passive bounce returns less energy than a powered one. The location of the feet, lean, spin and incoming velocity influence the next flight. The controller never steers toward a target angle or a landing zone.

On the mat, the open gymnast reaches the feet slightly into the direction of travel. At touchdown the game measures the centre of mass, rotational inertia and foot position on the posed rig. Translational and rotational energy set knee compression and mat depth. Angular momentum about the support point determines how the athlete tips, with braking limited by friction and how far pressure can move under the sole.

After compression the game estimates where a foot must land to arrest motion. It uses a simplified [capture point model from Pratt and Tedrake](https://groups.csail.mit.edu/robotics-center/public_papers/Pratt05.pdf#page=13), with `x + vx / sqrt(g / h)` evaluated at the estimated height of the crouch. Each swing takes time, each new foot strike dissipates energy, and balance is checked again. The gymnast can take up to three recovery steps before falling. Bringing the trailing foot alongside does not count. The pose solver places both feet individually, rolls the socks against the surface and adjusts the hips to keep the mass over the simulated trajectory.

The approach, bed response, spin, friction, reaction times and step limits are game tuning. They have not been calibrated against a particular athlete or apparatus. Travel stays on the centre line. Practice allows straight jumps and omits competition scoring.

The 20 m runway, 2.85 × 0.92 m bed measured along the webbing, 45 to 70 cm rise and 6 × 3 m landing area follow the [FIG Apparatus Norms, TRA 2, pp. 95–99](https://www.gymfed.cz/data/prilohy/001/271/P%C5%99%C3%ADloha%C4%8D.1FIGApparatusNorms2022.pdf#page=95). Pass types and mat markings follow the [2025–2028 Trampoline Code of Points](https://www.gymbc.org/media/1wbnaeax/fig-tra-cop-2025-2028.pdf#page=39). The original procedural model uses the [Eurotramp Ultimate DMT 6×6](https://www.eurotramp.com/en/products/ultimate-dmt-6x6) as a visual reference.

## Rendering

The playable gymnast, materials and hall lighting use the runtime files from `visual-upgrade` at `73b82d9`, adapted to the `web/` layout. The fitted mesh is display-only. The unmodified measuring rig supplies inertia and collision geometry. The running and landing controllers retain independent knees, ankles and arms. During recovery, the rendered socks use the exact sole profile that the landing solver measured.

A held pose shares its deformed mesh across frames. Changing one arm leaves the trouser buffers alone. The renderer reuses packed normals, limits the drawing buffer to three million pixels, and stops drawing once the landing settles. The offline build embeds only the gameplay maps and shading data. The reference gallery and videos stay out of the bundle.

## Checks

Run `node --test web/dmt/*.test.js` for the DMT checks or `npm test` for the whole project. The tests compare shared timing with Free Play, exercise half-outs and linked twists, vary display rates, cover early and late hurdles, check the front floor guard, verify both replay routes, and measure foot contact, balance and recovery through each landing. Rebuild with `npm run dmt` after editing source or saved clips.
