# Vault

Run `npm ci`, `npm run vault` and `npm run play` at the repository root. Open [Vault](http://127.0.0.1:5280/vault/) or the built `web/vault/index.html` in a WebGL 2 browser. The HTML also plays offline. For the game selector, use [the site preview](../../design/home/README.md#run-a-preview).

## Try a vault

Tap **Run**. The gymnast starts toward a handspring. Choose the mount on the runway, then press and hold **Hurdle** when the marker reaches green. The same button becomes **Block**. Release it in the next green band. Leave the gymnast straight for a layout.

### Yurchenko double pike

1. During the run, tap **Round-off** (←). Check that the mount reads **Yurchenko**. You can change your mind until you hurdle. A round-off needs one extra stride of space.
2. Hold **Hurdle** (Space) in the first green band. Keep holding for full power.
3. Before you reach the table, hold **Pike** (D) with your other thumb or hand. Release **Block** (Space) in the second green band. Keep holding Pike.
4. When the **Pike** button turns green, release it to open for landing. Opening too soon can leave you short. Staying folded too long can put you on the mat before you extend.

Choose **Examples** → **Watch** for a [Yurchenko double pike](http://127.0.0.1:5280/vault/?entry=yurchenko&flight=double-pike&athlete=female). The demonstration uses the same controls. **Practice** returns to a fresh run. The example choices in the URL only affect playback.

### Vary the flight

- **Power** comes from the length of the hold before you release Block. A full hold gives enough momentum for a layout or a double in a tight shape. For a single tuck or pike, tap Hurdle, then press again closer to the table. Aim for about 52% power for a tuck or 59% for a pike. A short pulse near 15% gives a repulsion without a salto.
- **Shape** stays under your control. Hold Tuck or Pike to speed up, slide your thumb across the shape buttons to change, or release to open. Press Layout to straighten while another shape key is held.
- **Twist** adds half a turn per tap after leaving the table. Start early to link turns. During a twist the gymnast tucks into puck or extends out of pike. The held shape takes over again after the twist.
- **Replay** shows the actual presses and releases from your attempt. Green marks on the timeline show the inputs. Slow down, step one 5 ms sample at a time or switch cameras to inspect the contacts. **Retry** starts another run. **Menu** returns to the practice screen.

| Keyboard | Action |
| --- | --- |
| Space | Tap to run. Hold to hurdle and charge, release to block. Tap after takeoff for a half twist. |
| ← / → during the run | Round-off / forward. Either starts with no turn onto the table. |
| ↑ | Cycle the turn onto the table while running. Add a half twist in second flight. |
| Hold S / D / F | Tuck / pike / layout. Release to open or return to the other held shape. |
| V / P | Open examples from the start screen / replay the last attempt from results |
| Space / ← / → / Esc in replay | Play or pause / previous sample / next sample / leave replay |
| R / C / A / H | Reset / switch camera / toggle impact sounds / help |

## Entries

Tap **Forward** (→) or **Round-off** (←) during the run. Each tap on **Turn** (↑) moves down one row in that group and wraps back to the start. The name on the timing bar changes immediately. The hurdle commits the entry.

| Entry | Onto the board | Turn taps | First flight and support | Salto |
| --- | --- | --- | --- | --- |
| Handspring | Forward | 0 | Front handspring | Front |
| Tsukahara | Forward | 1 | ¼ on, square up on the table | Back |
| Half-on | Forward | 2 | ½ on | Back |
| Kasamatsu | Forward | 3 | Opposite ¼ on, turn through support | Back, add a full twist |
| Full-on | Forward | 4 | Full turn onto the table | Front |
| Yurchenko | Round-off | 0 | Back handspring | Back |
| Round-off ½ on | Round-off | 1 | ½ turn onto the table | Front |
| Round-off ¾ on | Round-off | 2 | ¾ on, square up on the table | Back |
| Round-off full on | Round-off | 3 | Full turn into a back handspring | Back |

[The example catalogue](course.js) demonstrates 45 combinations, including single and double saltos, repulsions without a salto and the handspring Yamashita. Live flights are open-ended. Turns onto the table are separate from the twists shown in the result. For a Kasamatsu, use the opposite quarter turn to a Tsukahara and add two half twists in the air. See the [turning comparison](https://www.flogymnastics.com/articles/6317149-whats-the-difference-between-a-kasamatsu-a-tsukahara).

The groupings follow the [women's code, §10.3](https://www.gymnastics.sport/publicdir/rules/files/en_1.1-%20WAG%20Code%20of%20Points%202024-2028.pdf#page=40) and [men's code, §13](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20MAG%20Code%20of%20Points%202025-2028.pdf#page=82). The historical full-turn round-off entry is in the [2022–24 men's tables](https://www.ngja.org/wp-content/uploads/2022/08/2022-2024-Fig-Code-of-Points.pdf#page=118). This is a practice game. Both gymnasts can try every entry, and results describe the landing without assigning FIG scores.

## Motion references

The approach and support poses use visual comparisons from the [London men's final](https://www.youtube.com/watch?v=Nkd39-BwXto), [Tokyo men's final](https://www.youtube.com/watch?v=PpXNQV33hcg), [Tokyo women's final](https://www.youtube.com/watch?v=htVvvFRN9jk) and [Paris women's final](https://www.youtube.com/watch?v=yKpCi871Yls). The game renders its own rig and contains no competition footage.

- Compare the accelerating stride, raised knee and two-foot punch in the [handspring clips](https://balancebeamsituation.com/elite-skill-database/handspring-rudi-chusovitina/) with the longer reach into the round-off in the [Amanar sequences](https://balancebeamsituation.com/2018/06/20/the-amanar-rankings/). On the round-off, one hand takes weight first. The legs join overhead and the feet snap down facing the runway.
- In a [Tsukahara pike](https://balancebeamsituation.com/elite-skill-database/tsukahara-back-pike/), the shoulders are still turning when the first hand arrives. The side-on plant fixes that hand while the second comes down. The [entry solver](entry.js) uses the posed palms and rolling soles to locate the supports.
- The [apparatus](apparatus.js) uses a 25 m runway, a 1.20 × 0.95 m table at 1.25 or 1.35 m, a collar for round-offs and a 6 × 2.5 m landing area. See the [FIG apparatus norms](https://a.storyblok.com/f/166478/x/2ef2b9a791/en_apparatus-norms.pdf#page=36).

For numerical targets, [Kinematics of different vault techniques in elite male gymnasts, table 3](https://doi.org/10.1038/s41598-026-55316-z) reports 16 trials by eight men at the 2022 Chinese championships. The tests compare full-effort entries on the higher table with these group means. Approach speed is measured at the board, after any round-off. Angles are relative to horizontal.

| Family | Speed at board | Contact time | Hands to centre of mass at contact / release | Launch angle | Peak centre of mass |
| --- | --- | --- | --- | --- | --- |
| Handspring | 7.80 m/s | 0.15 s | 27.79° / 81.76° | 49.81° | 3.09 m |
| Tsukahara | 7.45 m/s | 0.15 s | 39.80° / 82.17° | 44.84° | 2.95 m |
| Yurchenko | 5.61 m/s | 0.16 s | 41.57° / 76.82° | 40.46° | 2.86 m |

## Simulation and checks

[Vault](pass.js) extends [Flight](../flight.js). The run and contacts use the Double Mini stride, tumbling round-off and a planned path between fixed supports. All entries share the same sprint. Timing and the length of the charge set one impulse at hand release. In second flight, gravity moves the centre of mass and the rig's changing inertia sets the flip rate. Tucking speeds up rotation and opening slows it. A twist has preparation, acceleration, cruise, braking and a landing reserve. The engine rejects requests that cannot finish in time.

The opening cue estimates which rotation is reachable from the current pose, spin and time left in flight. Only the player's inputs change the pose. The first body part to hit the mat, rotation, foot position and remaining momentum determine a stick, recovery steps or a fall. The model simplifies motion to a single lane with axial turns. The timing windows, twist limits and lower-table adjustments are gameplay choices. The study calibrates three families and does not validate individual skills or athletes.

Run `node --test web/vault/pass.test.js` for contact, flight, landing and replay checks, including all 90 examples across both gymnasts. `npm test` and `npm run test:wasm` exercise the shared engine. `npm run build:site` followed by `npm run check:site` checks the hosted routes, controls and saved choices.
