# Trampoline element difficulty

Trampoline Free Play adds the difficulty of each successful element using §17.1.1–6 of the 2025–2028 Code of Points. The total is for practice and can include repeats. The competition exercise bonuses and other judging components are outside the Free Play calculation. [Official Trampoline Code of Points](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=16)

## Arithmetic

Let `q` be the number of somersault quarters, `n = floor(q / 4)` and `r = q mod 4`. Euclidean division gives exactly `q = 4n + r`, where `0 ≤ r < 4`. The base value in tenths is the corresponding entry of `[0, 5, 10, 16, 22]` plus `r`. The completed-rotation entries already include all quarters in the completed somersaults. Five or more complete somersaults have no base value in the published schedule and receive no award in Free Play.

For `t ≥ 0` twist turns, the number `h` of credited half twists is `max(0, ceil(2t − ½))`. More explicitly, `h = 0` through `t = ¼`, and each positive integer `h` covers `(2h − 1) / 4 < t ≤ (2h + 1) / 4`. The ceiling inequality `x ≤ ceil(x) < x + 1` gives these endpoints directly. These adjacent intervals are disjoint and cover every `t ≥ 0`, so the credit is unique. [Difficulty judging thresholds, §21.4.3](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=22)

The base and `h` are added to the position, backward-rotation and extra-twist bonuses independently. The checker models the bonuses by their individual rule intervals while the game groups them by completed somersault count. The backward bonus uses the inclusive endpoints in §17.1.6.1. The abbreviated table has shorter ranges, and the published tucked 2¾ back with a half twist scores 1.5, which includes the backward bonus at 990°. [Official difficulty examples](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=57)

The simulation supplies successful contact, direction and body position. It classifies upright landings in whole somersaults and body contacts in quarters, using the rotation since takeoff. For zero somersault rotation, a tuck, pike, straddle or seat drop receives 0.1 when there is no twist. The proof starts at the classified input and uses exact arithmetic. The game stores and adds integer tenths, then formats the display with one decimal place.

## Verify

With `proofs/requirements.txt` installed, run `python3 proofs/difficulty.py`. It translates the actual JavaScript arithmetic to Z3 and checks that all counterexample queries are unsatisfiable. `node --test web/score.test.js web/drop-score.test.js` separately runs the JavaScript and covers the landing-to-score mapping, published examples and the session tally.
