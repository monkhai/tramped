# Vault

Run `npm ci`, `npm run vault` and `npm run play` at the repository root. Open [Vault](http://127.0.0.1:5280/vault/) or the built `web/vault/index.html` in a WebGL 2 browser. The HTML also plays offline. For the game selector, use [the site preview](../../design/home/README.md#run-a-preview).

## Try a vault

1. Keep **Yurchenko** and **Layout** selected. **Watch** shows the run, round-off, board, handspring, block and landing. Green ticks on the timeline mark inputs. Use the slow speeds or step one 5 ms sample at a time.
2. Choose **Practice** and tap **Run**. Tap **Hurdle** in the green band, then **Block** in the next band. Aim for the middle of each. The game slows down around the timing windows.
3. For a first landing, leave the layout straight. On the next run, tap **½ twist** after the block. Add taps early to link turns. For a [handspring double tuck](http://127.0.0.1:5280/vault/?entry=handspring&flight=double-tuck), use **Open** in the last band to extend for landing.
4. **Replay** shows your actual inputs. Switch between Follow, Side and High to inspect the hands and feet. **Retry** starts another run. **Change** returns to the entry and flight choices.

| Keyboard | Action |
| --- | --- |
| Space | Press once per action shown on the main button |
| ↑ | Request another half twist in second flight |
| Hold S, D or F | Override the shape with tuck, pike or straight. Release to return to the selected shape. |
| V / P | Watch the example from setup / replay the last attempt from results |
| Space / ← / → / Esc in replay | Play or pause / previous sample / next sample / leave replay |
| R / C / A / H | Reset / switch camera / toggle impact sounds / help |

## Entries

The entry determines the approach to the board, the turn onto the table and the direction of the salto. The flight menu selects the effort and starting shape. The URL keeps the selection, for example [round-off half-on with the female gymnast](http://127.0.0.1:5280/vault/?entry=roundoff-half&athlete=female).

| Entry | Onto the board | First flight and support | Salto |
| --- | --- | --- | --- |
| Handspring | Forward | Front handspring | Front |
| Tsukahara | Forward | ¼ on, square up on the table | Back |
| Half-on | Forward | ½ on | Back |
| Kasamatsu | Forward | Opposite ¼ on, turn through support | Back with a full twist included |
| Full-on | Forward | Full turn onto the table | Front |
| Yurchenko | Round-off | Back handspring | Back |
| Round-off ½ on | Round-off | ½ turn onto the table | Front |
| Round-off ¾ on | Round-off | ¾ on, square up on the table | Back |
| Round-off full on | Round-off | Full turn into a back handspring | Back |

[The entry catalogue](course.js) offers 45 entry and flight combinations. These include single and double saltos, repulsions without a salto and the handspring Yamashita. Turns onto the table are separate from the twists shown in the result. The Kasamatsu uses the opposite quarter turn to the Tsukahara for a given twist direction. See the [turning comparison](https://www.flogymnastics.com/articles/6317149-whats-the-difference-between-a-kasamatsu-a-tsukahara).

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

[Vault](pass.js) extends [Flight](../flight.js). The run and contacts use the Double Mini stride, tumbling round-off and a planned path between fixed supports. Timing controls the impulse at hand release. In second flight, gravity moves the centre of mass and the rig's changing inertia sets the flip rate. Tucking speeds up rotation and opening slows it. A twist has preparation, acceleration, cruise, braking and a landing reserve. The engine rejects requests that cannot finish in time.

The opening cue predicts when to extend. Only the player's inputs change the pose. The first body part to hit the mat, rotation, foot position and remaining momentum determine a stick, recovery steps or a fall. The model simplifies motion to a single lane with axial turns. The timing windows, twist limits and lower-table adjustments are gameplay choices. The study calibrates three families and does not validate individual skills or athletes.

Run `node --test web/vault/pass.test.js` for contact, flight, landing and replay checks, including all 90 examples across both gymnasts. `npm test` and `npm run test:wasm` exercise the shared engine. `npm run build:site` followed by `npm run check:site` checks the hosted routes, controls and saved choices.
