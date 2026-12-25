# Twist input at touchdown · LYR-165

In High Bounce, tap **↑** late in the descent while holding Space. Before the fix, the first bounce had 26 consecutive 5 ms input ticks, from 1.385 s through 1.510 s after takeoff, where the tap caused a **Twist unfinished** miss with 0° of yaw. The turn was still preparing when the bed confirmed touchdown. Judging the whole queued rotation charged 180° against that bounce.

Each twist tap now belongs to the first bounce on which it starts to rotate. The landing verdict uses the remaining angle of the tap in progress. Unstarted taps wait for the next takeoff and keep their original sizes and order, including mixed quarter and half twists. The spring controller still allows up to 15° of shortfall in the turn already underway. Double Mini carries taps through the flat bed and clears the queue on the final mat.

## Machine-checked rule

`proof:twist` translates the shipped JavaScript landing calculation to Z3 and asks for counterexamples. The script checks arbitrary pairs of ordered taps, including both quarter and half twists. An exact turn boundary, including a small rounding allowance, leaves that tap and all following taps queued. At most one tap can contribute a shortfall. Every carried tap keeps its original angle.

The proof uses exact arithmetic and assumes the controller supplies ordered, non-overlapping yaw intervals. The game tests cover floating-point samples, actual contact and the queue’s order across the next launch with the JavaScript and WebAssembly solvers.

```sh
python3 -m venv /tmp/tramped-twist-proof
. /tmp/tramped-twist-proof/bin/activate
python3 -m pip install -r proofs/requirements.txt
npm ci
npm run proof:twist
npm test
npm run test:wasm
```
