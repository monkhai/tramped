# Diving

From the repository root, run `npm ci`, `npm run diving` and `npm run play`. Open [the pool](http://127.0.0.1:5280/diving/) in a WebGL 2 browser. The generated `web/diving/index.html` also works offline. To play from the [game selector](../../design/home/README.md), use `npm run build:site` and `npm run preview`.

## First dive

[Watch a forward 2½](http://127.0.0.1:5280/diving/?height=3&watch=first) or open **Pause → Watch a forward 2½** from the board. You can do it from all five heights. Hold **→** or **Front** to 100% and let go. Use **Space** or the gold button for the rest of the dive. Amber means get ready. Aim for the white line in the middle of the green band.

On a **springboard**, use three evenly spaced presses.

1. **Walk** starts the approach immediately. Look for two white stripes and a green band on the board.
2. **Plant** as the third step lands on the green band. This sets the angle to 23°. An earlier tap gives you more height but less clearance. A later tap sends you farther out. Skip the tap and the diver carries on at 45°.
3. **Lift** one beat later. As both feet bend the board down, press and hold at its lowest point. The marker comes back through the centre just as the board starts to rebound.

On a **platform**, start with **Lean**. Let the gold dots sweep back and forth as many times as you want. Press **Lock** at the centre for 29°, then hold **Lift** at the bottom of the knee bend.

On either start, keep holding through takeoff to tuck. **Release** as the marker reaches the centre on the 2½ pass to open for entry. To add another flip, keep holding until it comes back. The meter shows the next available pass or tells you when this is your last one.

If the marker goes by too fast, drag or scroll **Speed** to **50%**. Watch it approach the white line and aim to let go as it crosses. Return to **75%** when you know the rhythm.

The meter estimates when to release. It waits for a steady shape, disappears during a twist and updates when the shape settles again. It never releases a hold or corrects an entry. You can turn off **Show when to open in flight** in Pause.

After a miss, use **Replay** to see your timing or **Watch 2½** to see a clean dive from the same height. Exit the example to return to your score. Press Space once to return to the board. The next press starts a fresh walk or lean.

## Manual dives

Tap **Lift** and release before takeoff to stay straight. An early or late press adds less height. Skip Lift for a standard jump. A held shape button takes priority over a held Lift. Releasing the shape opens the diver, even if you are still pressing Lift.

On the **10 m platform**, hold → or **Front** and release near 32%. Start leaning and lock at 29°. Tap Lift in green and stay straight for a hands-first entry. If you skip Lift, try 34% instead. Without any rotation you jump feet first.

On the **3 m springboard**, start walking, hold → or **Front** and release near 37%. Plant at 23° on the third step. The diver hurdles onto the tip. Time Lift as the board bends and keep the diver straight. If you skip Lift, try a slightly stronger charge around 43%.

For a **forward 4½**, charge Front to 100% on the 3 m board. Plant at 23°, hold Tuck through takeoff and time Lift in green. Pass 2½ and 3½, then release Tuck on 4½, about 1.9 seconds after the feet leave the board at the default 75% speed. Watch the example at half speed to see the opening.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Start the springboard approach | Space | Walk |
| Set the springboard angle | Space on step three | Plant |
| Start rocking on a platform | Space | Lean |
| Choose the platform angle and start the dip | Space at the desired angle | Lock |
| Add height on any start | Space when the marker reaches green | Lift |
| Lift and tuck with a flip charged | Hold the third Space press | Hold Lift |
| Open for entry | Release Space or the shape key | Lift your finger |
| Adjust game speed | Scroll or drag Speed | Drag Speed |
| Return to the board after a score | Space | Ready |
| Charge rotation | Hold ← for back or → for front | Hold Back or Front |
| Change shape | Hold A, S, D or F | Hold Puck, Tuck, Pike or Layout. Slide between them. |
| Twist in flight | ↑ for a half, Shift + ↑ for a quarter | Tap Twist for each half |
| Watch the example or your last attempt | V or P | Example or Replay |
| Cycle through Follow, Side and Wide | C | Camera |
| Reset to the selected height | R | Reset |
| Pause and see controls | H | Pause |

**Before takeoff**, release the arrow to keep the power shown. Start another hold in either direction to replace it. You can do this before or after Space, during the hurdle and even on the rebound after Lift. If you hold through takeoff, the diver uses the charge you have built at that instant.

**Takeoff angle** is measured from vertical. At 0° you jump straight up. At 45° you trade height for clearance. Every degree in the green band gives a different trajectory. The second press keeps the whole degree shown on the gauge. The springboard offers one sweep during the walk. The platform allows either direction of swing.

**In flight**, the arrows can no longer add or reverse a flip. Tuck to spin faster or open by releasing the shape. Hold Puck to stay folded through a twist. Tap Twist repeatedly to link halves without unwinding the arms in between. Give the arms time to reach overhead before the water.

**Edge hits** end the controlled part of a dive and score zero. To try one, select the 10 m platform and charge Back to 100%. Start leaning, let the angle swing back down to 14° and lock. Stay straight and skip Lift. Watch the feet clip the edge in the side camera.

**Replay** shows elapsed simulation time and which buttons were held. Press Space to pause or play, use ← and → to move one simulation tick, or drag the timeline. The replay button cycles through normal, half and quarter speed relative to the Speed slider. Escape exits the replay.

## Examples

Each example uses ordinary controls, including the same opening and twist delays as a live dive. Use `?height=5` to start on a particular platform. Add `&watch=first` for the introductory 2½ or `&watch=1` for the example below.

| Start | Watch |
| --- | --- |
| 1 m springboard | [Forward 1½ pike](http://127.0.0.1:5280/diving/?height=1&watch=1) |
| 3 m springboard | [Forward 4½ tuck](http://127.0.0.1:5280/diving/?height=3&watch=1) |
| 5 m platform | [Back 1½ puck with a half twist](http://127.0.0.1:5280/diving/?height=5&watch=1) |
| 7.5 m platform | [Forward 2½ pike with a full twist](http://127.0.0.1:5280/diving/?height=7.5&watch=1) |
| 10 m platform | [Forward 2½ tuck with two twists](http://127.0.0.1:5280/diving/?height=10&watch=1) |

## How it works

- The [springboard approach](hurdle.js) solves the stance and swing legs separately. The three board stripes use the same foot positions. The angle sweeps through 23° at the third footfall, 1.26 simulation seconds into the walk. The plant tap records the angle without interrupting the stride. The diver hurdles from one foot and lands on two. The landing speed loads a [damped spring](takeoff.js) that reaches its deepest point about 1.26 seconds after the plant.
- The [platform lean](takeoff.js) moves the hips, spine and shoulders over planted feet. The first forward swing takes 0.96 simulation seconds. After that each full cycle takes 2.4 seconds. Once the player locks the angle, the motion blends into the first 260 ms of the dip. Peak knee flexion comes 405 ms into the push. At the reference angles a perfect lift adds 0.35 m on a platform and 0.76 m on a springboard.
- The [diving rig](athlete.js) uses the selected athlete and team print with competition briefs or a sleeveless racing suit. The [twist](twist.js) raises one hand above the head and folds the other arm across the chest. The visual rig eases the forearms into the wrap and uses the contact pose at entry.
- [Flight](dive.js) uses Tramped’s 200 Hz input and pose controller. The last arrow charge sets a single signed impulse at toe-off. The timed presses supply no rotation. The centre of mass follows a ballistic path while the current pose changes the rotation rate. Twisting the same shape around its long axis gives no extra somersault impulse.
- The [opening guide](timing.js) estimates when the extended hands would meet the water. It projects the rotation remaining at the open rate, including the time it takes to unfold. It shows reachable half-integer rotations with enough time to reach overhead. The green band has a 15° margin on either side of vertical, leaving room inside the judge's 20° limit for differences in actual hand contact. Edge clearance is a separate challenge.
- The [input clock](../input-clock.js) keeps up to 260 ms of recent history during a dive. If a press or release arrives late, it replays the inputs in timestamp order from the matching checkpoint. The hands can reach the water sooner after a delayed opening. The entry becomes final when the score appears. Letting go after contact cannot change it.
- The [edge check](edge.js) samples the moving limbs and torso against the top, sides and underside of the apparatus. First contact transfers the pose and velocity to the [articulated fall solver](../fall.js) in the flip plane. A fall can end on the deck or continue to the pool.
- [Entry](entry.js) locates first water contact on the moving rig within the last tick. A clean entry requires hands first, arms extended, an open body, a completed twist and no more than 20° from vertical. The practice score measures entry alignment out of 10. Difficulty and competition judging are outside this score.
- [Replay](replay.js) keeps the entire springboard walk or up to one cycle of platform leaning and the entire dive that follows, including the effect of delayed inputs. Live play and replay sample the approach curves between ticks and interpolate positions and continuous angles in flight. A short filter on the displayed joints softens a change of hold. It fades out near the edge and the water. The input clock, rotation, timing guide and score use the original simulation ticks.
- [Water](water.js) reflects the moving diver and hall, refracts the pool markings and tracks the foam where the limbs cross the surface. A separate ripple starts at first contact. [Spray](splash.js) depends on entry speed, the first body part to touch and how much of the body lies across the surface. Droplets and the returning jet use elapsed time since contact so a backward seek reproduces the same splash.

Run `node --test web/diving/*.test.js` or add `--import ./engine/enable.mjs` before `--test` to exercise WebAssembly. The full site check covers both keyboard and phone navigation into and out of the pool.

## Compare entries

Watch the [10 m twisting dive](http://127.0.0.1:5280/diving/?height=10&watch=example) and the [10 m splash](http://127.0.0.1:5280/diving/?height=10&watch=splash) with the same camera and takeoff timing. The splash example releases Front at 47% on 10 m and stays straight. Both replays work at any of the five heights.

Select **10 m** and try these at **50%** speed. For the manual jumps, lock at **29°** and tap **Lift** at the bottom of the dip. Leave the shape keys alone except for the last attempt.

| Try | Look for |
| --- | --- |
| **Pause → Watch a forward 2½** | A narrow opening around the hands, then a small plume as the heels disappear. |
| Jump without charging either arrow | The feet break the water first. A taller jet rises as the opening closes. |
| Charge **Front** to about 50% and release before the jump | The diver hits at an angle. A broad sheet breaks up into spray and foam. |
| Charge **Front** to 100% and hold **Tuck** all the way to contact | The legs fold against the body, giving the spray a more compact shape. |

All three misses can score zero. The water responds to how the diver hits it. Pause the replay and scrub through the first half second after contact to compare them.

## Rotation timing

The Speed slider runs from 25% to 100% of real time and starts at 75%. The browser remembers the selected speed when local storage is available. Changing speed scales the clock while keeping 5 ms simulation ticks. Springboard charges up to 50% retain the same response as a platform. Above that, the springboard supplies progressively more angular momentum at takeoff. The inertia allowance also increases so a tight tuck stays near 1,088°/s at full charge. The takeoff angle redirects the launch velocity without altering the flip impulse. Every entry still depends on when the player opens.

The [Olympic 3 m analysis, table 1](https://csb-scb.com/wp-content/uploads/2019/04/CSB2000_11th_FullProceedings.pdf#page=45) provides a reference for mid-flight tuck speeds on reverse and inward dives. The [3 m twisting study, figure 1 and table 1](https://ojs.ub.uni-konstanz.de/cpa/article/download/6503/5870#page=3) informed the transition from wrapped arms to pike. In the [timing tests](competition.test.js), a held pike follows three half-twist taps and opens 1.08 simulation seconds after takeoff. The game uses a forward approach for both rotation directions, so the study serves as a timing reference.

## Movement references

The approach uses curves fitted to published measurements and adapted to the Tramped rig. These are original poses. The timing and joint angles combine observations across athletes.

- **Walk and hurdle.** The stance foot rolls from heel to toe, with a brief overlap between steps, following the [normal gait cycle](https://now.aapmr.org/biomechanics-normal-gait/). The step lengths increase from 0.60 to 0.67 to 0.855 m. The power knee stays bent during the first 160 ms of the last step. The free knee drives up and the legs come together near the apex. [Dennis Rewt’s joint traces](https://era.ed.ac.uk/server/api/core/bitstreams/a79db20e-31c6-4e53-826f-e7026a56f160/content#page=59) in figures 5.2–5.3 and 5.6–5.11 also informed the hip and knee flexion before touchdown.
- **Board contact.** The [3 m competition study](https://assets.its.uiowa.edu/com/elearning/Anatomy/Pizzimenti/canada_divers1991.pdf#page=133) provided reference sequences and timing for the hurdle and two-foot rebound. Both boards use a 0.74 s hurdle and about 0.45 s of contact. The diver opens the hips first, then extends the knees and ankles as the board rises.
- **Platform.** [Mkaouer and colleagues’ study of standing somersaults](https://pmc.ncbi.nlm.nih.gov/articles/PMC4096086/) measured five gymnasts using three arm swings. The platform push uses the middle technique’s approximate 220° shoulder excursion and 77° knee bend. The hands continue overhead for the dive while the player controls the rotation.

### Finals footage and stills

- In the [Beijing 2008 platform clip](https://makeagif.com/gif/top-3-olympic-10m-platform-diving-scores-ever-top-moments-7eff6x), the hands reverse direction before the legs have finished bending. The platform push starts the arm swing while the centre of mass is still dropping. The [London 2012 platform clip](https://tenor.com/view/spinning-dive-paola-espinosa-sanchez-olympics-magnificent-dive-high-dive-gif-22567002) also shows the long reach out of a compact tuck.
- The [Tokyo 2020 synchronised springboard final](https://tenor.com/view/diving-mike-hixon-andrew-capobianco-usa-synchronized-diving-team-nbc-olympics-gif-22851036) shows a high knee, a closing step and an arm sweep past the hips on the way down. At the deepest board bend the arms are already rising and the knees are still loaded. The legs open before the hands reach overhead for entry.
- The [Tokyo platform entry](https://tenor.com/view/diving-quan-hongchan-olympics-perfect-dive-olympic-diving-gif-5228377158804889304) shows the hands meeting overhead on the way down. For the [flat-hand entry described by FINA](https://resources.fina.org/fina/document/2021/01/11/8f52177b-98f1-4ebb-aec1-55b9d7a7a9a3/fina_dv_brochure_-_105x148mm_06_hr.pdf#page=27), the wrists turn in sequence and one palm settles across the other. The spray begins when the visible hands touch. Scoring still uses the original contact pose.
- The [Paris 2024 springboard](https://www.worldaquatics.com/photos/4079126/men-3m-springboard-final-day-135-paris-2024-olympic-games) and [platform](https://www.worldaquatics.com/photos/4080322/men-10m-platform-final-day-15-paris-2024-olympic-games) finals photo sets helped place the overlapping hands under the calves in pike and the high and low arms in a twist.

The clips establish the order of the movements. Playback speeds vary, so the game keeps its own takeoff and flight timings. The clean entry holds the legs in line through the surface before the underwater fold, informed by [research on the pull-out and trapped air](https://meetings-archive.aps.org/dfd/2022/a01/7). The splash is a visual approximation.

The [NFHS approach illustrations and notes](https://assets.nfhs.org/umbraco/media/1017138/2020-21-diving-officials-guidelines-manual.pdf#page=15) informed the raised knee and landing on two feet. The arm positions draw on the [FINA diving manual, figure 6.27](https://resources.fina.org/fina/document/2021/03/02/57dafac3-31f3-4935-927c-826dbbced46e/2020-09-24-FINA-Diving-Officials-Manual-2017-2021.pdf#page=43) and competition images of [Jack Laugher](https://www.businessinsider.com/diver-sport-is-a-bitch-after-woeful-tokyo-olympics-display-2021-7) and [Cao Yuan](https://www.scmp.com/sport/paris-olympics-2024/aquatics/article/3274036/paris-olympics-diving-champion-cao-yuan-backs-china-fend-us-medal-scrap). The straight entry follows the extended line visible in [Tom Daley and Matty Lee's Olympic platform dives](https://www.itv.com/news/2021-07-26/tokyo-2020-tom-daley-and-matty-lee-win-mens-synchronised-diving-gold). The game uses Tramped’s original models and generated poses.
