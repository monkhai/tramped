# Airborne twist taps · LYR-165

In Standard Release at max stats, tap **↑** at 100, 195, 300, 410 and 795 ms after takeoff. These are simulation times. All five taps fit and score 250 points. If a browser frame runs before dispatching the fifth keydown, the old controller uses the frame’s later simulation time. Applying the fifth at 850 ms leaves too little time for its preparation and rotation, so the game scores only four half twists. Both timestamps are airborne.

The input clock now uses the existing 100 ms replay window for delayed twist edges. It replays presses and releases in timestamp order from the same checkpoint and accepts a recovered tap only on its original flight. Inputs on the bed or during the practice drop cannot schedule a twist. Touchdown discards unstarted taps and judges any turn already in progress. Ground inputs and unused parts of the current skill expire before the next takeoff.

## Machine checks

`proof:twist` checks the live JavaScript shortfall calculation over exact real numbers. It proves that a tap can contribute at most its original angle, every fully completed or unstarted tap contributes zero, and at most one in an ordered sequence can contribute a shortfall. It also checks the counterexample using the Standard Release controller’s actual preparation time, turn duration and first-jump deadline.

The proof assumes ordered, non-overlapping yaw intervals. The replays check the input clock and the real controller, including delayed batches, the phase boundary at takeoff, and landing with queued quarter and half twists. The High Bounce replay checks the same five-tap result with the spring solver.

```sh
python3 -m venv /tmp/tramped-twist-proof
. /tmp/tramped-twist-proof/bin/activate
python3 -m pip install -r proofs/requirements.txt
npm ci
npm run proof:twist
npm test
npm run test:wasm
```
