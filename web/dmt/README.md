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

Choose **Spotter** to start with a straight flight from the slope. Charge your first flip as you descend onto the flat section. Perform the skill above the flat bed, land on it again and dismount. The **Watch pass** button demonstrates each route with a double front pike and a double front tuck with a half twist out. Both examples send ordinary key presses to the game.

| Key | Action |
| --- | --- |
| Space | Hold to run, release to hurdle. Hold again before a flat contact to drive the rebound. Hold after a result to start a new run. |
| ← or → | Charge the flip for about half a simulation second. Release on the bed or during the rise. An early release during the hurdle gives no rotation. |
| S, D, F | Tuck, pike and layout. A held layout gives a different impulse from a neutral straight body. Release the shape to open. |
| ↑ | Tap once per half twist. Tuck goes to puck. Pike opens to straight. |
| C | Cycle Follow, Side and High. High shows foot placement during compression. |
| M, R | Change pass type or reset. |
| A, H | Toggle the optional synthesized sounds or show the controls. Sound starts off. |
| V, P | Watch the example from the start screen or review a finished attempt. |
| Replay | Space pauses and plays. ← and → move one 5 ms simulation tick. Drag the slider, change view, or play at 1×, ½× or ¼×. Esc exits. The time display uses real seconds at normal playback speed. |

## Physics and limits

The gymnast uses the 200 Hz Free Play controller at max stats, including its time scale, charge on arrow release, opening, flip and twist impulses, poses, air drag and gravity. The slope converts approach velocity into bed load. The same spring solver runs on a shorter, narrower mesh with open ends, diagonal corner ties and three substeps per tick. A passive bounce returns less energy than a powered one. The location of the feet, lean, spin and incoming velocity influence the next flight. The controller never steers toward a target angle or a landing zone.

The approach acceleration, blocking and energy return are game tuning. They have not been calibrated against a particular physical trampoline. Travel stays on the centre line. The result describes a practice landing, including a possible recovery step. It allows straight jumps and omits competition scoring.

The 20 m runway, 2.85 × 0.92 m bed measured along the webbing, 45 to 70 cm rise and 6 × 3 m landing area follow the [FIG Apparatus Norms, TRA 2, pp. 95–99](https://www.gymfed.cz/data/prilohy/001/271/P%C5%99%C3%ADloha%C4%8D.1FIGApparatusNorms2022.pdf#page=95). Pass types and mat markings follow the [2025–2028 Trampoline Code of Points](https://www.gymbc.org/media/1wbnaeax/fig-tra-cop-2025-2028.pdf#page=39). The original procedural model uses the [Eurotramp Ultimate DMT 6×6](https://www.eurotramp.com/en/products/ultimate-dmt-6x6) as a visual reference.

## Checks

Run `node --test web/dmt/pass.test.js` for the DMT checks or `npm test` for the whole project. The tests compare live Free Play and Double Mini rotation under the same inputs, vary display rates, cover early and late hurdles, check the front floor guard and verify both replay routes. Rebuild with `npm run dmt` after editing source or saved clips.
