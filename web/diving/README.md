# Diving

From the repository root, run `npm ci`, `npm run diving` and `npm run play`. Open [the pool](http://127.0.0.1:5280/diving/) in a WebGL 2 browser. The generated `web/diving/index.html` also works offline. To play from the [game selector](../../design/home/README.md), use `npm run build:site` and `npm run preview`.

Start on the **10 m platform** and press **Dive** or Space. Watch the hands reach the surface. Try the **3 m springboard** next. The first hop loads the board, and the rebound adds height to the dive.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Start or repeat a dive | Space | Dive |
| Charge rotation | Hold ← for back or → for front | Hold Back or Front |
| Change shape | Hold A, S, D or F | Hold Puck, Tuck, Pike or Layout. Slide between them. |
| Twist in flight | ↑ for a half, Shift + ↑ for a quarter | Tap Twist for each half |
| Watch the example or your last attempt | V or P | Example or Replay |
| Cycle through Follow, Side and Wide | C | Camera |
| Reset to the selected height | R | Reset |
| Pause and see controls | H | Pause |

Release a direction to lock the charge or keep holding it through takeoff. You can charge before pressing Dive. After takeoff, tuck to spin faster or open by releasing the shape. Hold Puck to stay folded through a twist. Give the arms time to reach overhead before the water.

**Replay** shows which buttons were held. Press Space to pause or play, use ← and → to move one simulation tick, or drag the timeline. The speed button cycles through normal, half and quarter speed. Escape exits the replay.

## Examples

Each example uses ordinary controls, including the same opening and twist delays as a live dive. Use `?height=5` to start on a particular platform and add `&watch=1` to play the example.

| Start | Watch |
| --- | --- |
| 1 m springboard | [Forward 1½ pike](http://127.0.0.1:5280/diving/?height=1&watch=1) |
| 3 m springboard | [Forward 2½ tuck](http://127.0.0.1:5280/diving/?height=3&watch=1) |
| 5 m platform | [Back 1½ puck with a half twist](http://127.0.0.1:5280/diving/?height=5&watch=1) |
| 7.5 m platform | [Forward 2½ pike with a half twist](http://127.0.0.1:5280/diving/?height=7.5&watch=1) |
| 10 m platform | [Forward 3½ tuck with a half twist](http://127.0.0.1:5280/diving/?height=10&watch=1) |

## How it works

- [Takeoff](takeoff.js) models the loaded board as a damped spring. The board mesh and the support under the toes use the same bend profile. A rigid platform skips the loading cycle.
- [Flight](dive.js) uses Tramped’s 200 Hz input and pose controller. Each height has a fixed forward set for a basic dive. A charge sets a single signed impulse at toe-off. The centre of mass follows a ballistic path while the current pose changes the rotation rate. Twisting the same shape around its long axis gives no extra somersault impulse.
- [Entry](entry.js) locates first water contact on the moving rig within the last tick. A clean entry requires hands first, arms extended, an open body, a completed twist and no more than 20° from vertical. The practice score measures entry alignment out of 10. Difficulty and competition judging are outside this score.
- [Replay](replay.js) preserves the frames of one attempt, including the effect of delayed inputs. The [camera](camera.js), board and [splash](water.js) can all be drawn directly from a frame when scrubbing backwards.

Run `node --test web/diving/dive.test.js` or add `--import ./engine/enable.mjs` before `--test` to exercise WebAssembly. The full site check covers both keyboard and phone navigation into and out of the pool.
