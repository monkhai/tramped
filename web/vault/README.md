# Vault

Run `npm ci`, `npm run vault` and `npm run play` at the repository root. Open [Vault](http://127.0.0.1:5280/vault/) or the built `web/vault/index.html` in a WebGL 2 browser. The HTML also plays offline. For the game selector, use [the site preview](../../design/home/README.md#run-a-preview).

## Start like Double Mini

Tap **Run**, then tap **Jump** on the green stripe about 3.8 seconds later. Both taps use **Space**. That alone is enough for a handspring over the table.

For a front layout, hold **Front** (→) during the run, tap **Jump** as before and release → when your feet meet the springboard. Tap **Lift** (Space) before your hands leave the table. Stay straight and watch the landing.

### Yurchenko double pike

Keep the same rhythm. Use the other arrow for the round-off, then add a shape.

| When | Keyboard | Touch |
| --- | --- | --- |
| Start the run | Tap Space | Tap **Run** |
| On the runway | Hold ← until it fills | Hold **Back**. Check for **Yurchenko** and keep holding. |
| On the stripe | Tap Space while holding ← | Tap **Jump** with your other thumb. |
| Feet on the board | Release ← | Let go of **Back**. |
| Reaching for the table | Hold D and tap Space | Hold **Pike** with one thumb and tap **Lift** with the other. |
| Finishing the second flip | Release D | Let go of **Pike** when the button lights up to open for landing. |

Opening too early can leave you short of the double. Staying piked too long leaves too little time to reach for the mat. Try **From board** (B) after a charged attempt. It keeps your own entry, turn, power and timing errors. The gymnast waits at board release until you tap Lift, hold a shape or request a twist. Try a layout and a double from the same takeoff. **Full run** (Space) gives you another chance to change the approach.

### Change it in flight

- **Charge** controls the flip. A full arrow gives enough rotation for a layout or, in a tight shape, a double. For a single pike, tap Back on the runway to choose the round-off, then hold it again *after* Jump. Aim for 52% when you let go on the board. Try 44% for a single tuck. Those are starting points for a Yurchenko.
- **Shape** controls the rate of rotation. Hold A for puck, S for tuck, D for pike or F for layout. Slide across the shape buttons to change in flight. On a keyboard the most recent shape takes priority. Release to go back to the previous shape or let go of all shapes to open.
- **Turn** (↑) cycles entries through springboard contact. Once the feet leave the board, it becomes **Twist**. Each tap requests a half twist. Shift + ↑ requests a quarter. Tuck and pike straighten for a twist. Use A to twist in puck. There must be time to prepare, turn and slow down before touchdown.
- **Lift** adds height. You can tap it once after Jump, up to the moment your hands leave the table.

### Watch, try, repeat

Open **Watch a vault** (V) at the start or after a result. The first example is a [Yurchenko double pike](http://127.0.0.1:5280/vault/?entry=yurchenko&flight=double-pike&athlete=female). The examples use the same buttons as a live run. The entry and flight menus only change the demonstration. Tap **Run** when it ends to try your own vault.

| Keyboard | Action |
| --- | --- |
| P | Replay your attempt or leave playback |
| Space during replay | Play or pause. At the end, start a fresh run. **Again** repeats the recording. |
| ← / → during replay | Step backward or forward by one 5 ms simulation tick |
| Esc | Leave playback or open and close the controls |
| B / R | Practice from your board release / reset to the start |
| C / M / H | Cycle cameras / toggle impact sounds / pause and see controls |

Drag the replay timeline to a press or release. **1×** matches the rhythm of the live controls. Slower speeds keep the same timestamps. **Real** shows physical time, including the very brief springboard and table contacts. Vault reads your Trampoline key bindings in the same browser. A remapped game key takes priority over an optional shortcut.

## Entries

Hold **Front** (→) or **Back** (←) during the run. Each tap on **Turn** (↑) moves down one row in that group and wraps back to the start. Look for the entry name above the controls. Decide on a forward approach or round-off before the last stride. You can still turn onto the table up to the moment your feet leave the board.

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

[The example catalogue](course.js) demonstrates 61 combinations, including single and double saltos, repulsions without a salto and the handspring Yamashita. Live flights are open-ended. Turns onto the table are separate from the twists shown in the result. For a Kasamatsu, use the opposite quarter turn to a Tsukahara and add two half twists in the air. See the [turning comparison](https://www.flogymnastics.com/articles/6317149-whats-the-difference-between-a-kasamatsu-a-tsukahara).

The groupings follow the [women's code, §10.3](https://www.gymnastics.sport/publicdir/rules/files/en_1.1-%20WAG%20Code%20of%20Points%202024-2028.pdf#page=40) and [men's code, §13](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20MAG%20Code%20of%20Points%202025-2028.pdf#page=82). The historical full-turn round-off entry is in the [2022–24 men's tables](https://www.ngja.org/wp-content/uploads/2022/08/2022-2024-Fig-Code-of-Points.pdf#page=118). This is a practice game. Both gymnasts can try every entry, and results describe the landing without assigning FIG scores.

## Why these controls

- The first run is playable with two taps. [Andersen et al.](https://centerforgamescience.org/files/projects/game-abtesting/chi2012/chi2012.pdf) found that the value of tutorials varied with the game. [Trials Rising](https://www.redbull.com/int-en/trials-university-trials-rising-ubisoft-interview) teaches techniques a rider can reuse across obstacles. Vault starts with Double Mini’s familiar timing and offers a specific next move after landing.
- [London 2012](https://akamai.cdn.ea.com/eadownloads/u/f/manuals/GAME-LONDON2012/L2012_PC_DL_MG_AU.pdf#page=12) gives timed cues for a chosen vault. Here, the prompts follow the player's movement. The direct control in [Pro Gymnast](https://store.steampowered.com/app/1214520/Pro_Gymnast/) and the ground-to-air change of function in [Tony Hawk’s Pro Skater](https://support.activision.com/tony-hawks-pro-skater-1-2/articles/controls-and-tricks-in-tony-hawks-pro-skater-1-2) informed how one turn key works across the board.
- [Celeste’s timing windows](https://www.mattmakesgames.com/articles/celeste_and_forgiveness/index.html) and [Roll7’s account of tuning OlliOlli landings](https://mcvuk.com/development-news/olliollis-press-x-to-land-and-why-the-team-decided-to-make-it-more-forgiving/) informed the margin around a board release. A slightly mistimed release can still produce a flip. Further from centre it costs height and rotation. The gymnast may need a recovery step.
- [Rocket League’s training controls](https://www.rocketleague.com/news/season-7-changes-coming-to-custom-training?lang=en) let players concentrate on one shot. **From board** lets you isolate one short flight using your own approach. Changing a single input makes its effect easier to see.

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

Run `node --test web/vault/pass.test.js` for contact, flight, landing and replay checks, including all 122 example runs across both table heights. `npm test` and `npm run test:wasm` exercise the shared engine. `npm run build:site` followed by `npm run check:site` checks the hosted routes, controls and saved choices.
