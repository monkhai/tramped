# Diving

From the repository root, run `npm ci`, `npm run diving` and `npm run play`. Open [the pool](http://127.0.0.1:5280/diving/) in a WebGL 2 browser. The generated `web/diving/index.html` also works offline. To play from the [game selector](../../design/home/README.md), use `npm run build:site` and `npm run preview`.

Start on the **10 m platform** and press **Dive** or Space. After the score appears, press Space once to return to the board. You can change height or charge a flip before starting again.

On the **3 m springboard**, press Space to take three steps and hurdle onto the tip. Follow the white marker. As both feet land and the board bends, press Space again in the green zone for maximum height. You get one lift attempt per dive. An early or late press gives less height. Skipping the press gives the normal springboard rebound.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Start on a platform | Space | Dive |
| Begin a springboard approach | Space | Start |
| Add height on the rebound | Space when the marker reaches green | Lift |
| Return to the board after a score | Space | Ready |
| Charge rotation | Hold ← for back or → for front | Hold Back or Front |
| Change shape | Hold A, S, D or F | Hold Puck, Tuck, Pike or Layout. Slide between them. |
| Twist in flight | ↑ for a half, Shift + ↑ for a quarter | Tap Twist for each half |
| Watch the example or your last attempt | V or P | Example or Replay |
| Cycle through Follow, Side and Wide | C | Camera |
| Reset to the selected height | R | Reset |
| Pause and see controls | H | Pause |

Release a direction to lock the charge or keep holding it through takeoff. You can charge before starting. After takeoff, tuck to spin faster or open by releasing the shape. Hold Puck to stay folded through a twist. Tap Twist repeatedly to link halves without unwinding the arms in between. Give the arms time to reach overhead before the water.

**Replay** shows which buttons were held. Press Space to pause or play, use ← and → to move one simulation tick, or drag the timeline. The speed button cycles through normal, half and quarter speed. Escape exits the replay.

## Examples

Each example uses ordinary controls, including the same opening and twist delays as a live dive. Use `?height=5` to start on a particular platform and add `&watch=1` to play the example.

| Start | Watch |
| --- | --- |
| 1 m springboard | [Forward 1½ pike](http://127.0.0.1:5280/diving/?height=1&watch=1) |
| 3 m springboard | [Forward 3½ tuck](http://127.0.0.1:5280/diving/?height=3&watch=1) |
| 5 m platform | [Back 1½ puck with a half twist](http://127.0.0.1:5280/diving/?height=5&watch=1) |
| 7.5 m platform | [Forward 2½ pike with a full twist](http://127.0.0.1:5280/diving/?height=7.5&watch=1) |
| 10 m platform | [Forward 2½ tuck with two twists](http://127.0.0.1:5280/diving/?height=10&watch=1) |

## How it works

- The [approach](hurdle.js) solves the stance and swing legs separately, then launches the high-knee hurdle from one foot. The two-foot landing speed loads a [damped spring](takeoff.js). The green zone is centred on the first instant the board stops moving down. The game uses the original press timestamp and reports the extra height from the change in launch speed. A rigid platform skips the loading cycle.
- The [diving rig](athlete.js) uses the selected athlete and team print with competition briefs or a sleeveless racing suit. The [twist](twist.js) raises one hand above the head and folds the other arm across the chest. The rendered athlete and the water-contact test use the same arm targets.
- [Flight](dive.js) uses Tramped’s 200 Hz input and pose controller. Each height has a fixed forward set for a basic dive. A charge sets a single signed impulse at toe-off. The centre of mass follows a ballistic path while the current pose changes the rotation rate. Twisting the same shape around its long axis gives no extra somersault impulse.
- [Entry](entry.js) locates first water contact on the moving rig within the last tick. A clean entry requires hands first, arms extended, an open body, a completed twist and no more than 20° from vertical. The practice score measures entry alignment out of 10. Difficulty and competition judging are outside this score.
- [Replay](replay.js) preserves the frames of one attempt, including the effect of delayed inputs. The [camera](camera.js), board and [splash](water.js) can all be drawn directly from a frame when scrubbing backwards.

Run `node --test web/diving/dive.test.js` or add `--import ./engine/enable.mjs` before `--test` to exercise WebAssembly. The full site check covers both keyboard and phone navigation into and out of the pool.

## Movement references

The [NFHS approach illustrations and notes](https://assets.nfhs.org/umbraco/media/1017138/2020-21-diving-officials-guidelines-manual.pdf#page=15) informed the raised knee and landing on two feet. The arm positions draw on the [FINA diving manual, figure 6.27](https://resources.fina.org/fina/document/2021/03/02/57dafac3-31f3-4935-927c-826dbbced46e/2020-09-24-FINA-Diving-Officials-Manual-2017-2021.pdf#page=43) and competition images of [Jack Laugher](https://www.businessinsider.com/diver-sport-is-a-bitch-after-woeful-tokyo-olympics-display-2021-7) and [Cao Yuan](https://www.scmp.com/sport/paris-olympics-2024/aquatics/article/3274036/paris-olympics-diving-champion-cao-yuan-backs-china-fend-us-medal-scrap). The straight entry follows the extended line visible in [Tom Daley and Matty Lee's Olympic platform dives](https://www.itv.com/news/2021-07-26/tokyo-2020-tom-daley-and-matty-lee-win-mens-synchronised-diving-gold). The game uses Tramped’s original models and generated poses.
