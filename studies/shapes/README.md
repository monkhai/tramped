# Shape Studio

Run `npm ci` and `npm run shapes` from the repository root. Open Takeoff → Tuck in [Forward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/forward) or [Backward](http://127.0.0.1:5276/shapes.html#takeoff-tuck/backward).

## Set → Tuck and Set → Pike

Choose **From Set · Hold A** for the exit position held with **A**. The clip starts with the arms up and the gymnast already turning. Press **Play** to watch the last 50 ms of the hold. At **0 ms** the player releases **A** and presses **S** for tuck or **D** for pike.

| Fold | Forward | Backward | Study grip | Recorded grip |
| --- | --- | --- | --- | --- |
| Set → Tuck | [Chest first](http://127.0.0.1:5276/shapes.html#set-tuck/forward) | [Knees first](http://127.0.0.1:5276/shapes.html#set-tuck/backward) | +180 ms | +245 ms |
| Set → Pike | [Chest first](http://127.0.0.1:5276/shapes.html#set-pike/forward) | [Legs first](http://127.0.0.1:5276/shapes.html#set-pike/backward) | +230 ms | +310 ms |

Each link opens halfway through the study at 0.1×. Choose **Hold A** to see the exit, **A → S** or **A → D** to see the last held pose, or the grip marker to see where the hands settle. **Free Play** shows the recorded game at the same time. Press **D** in Studio to compare the other direction. Both versions share the same exit and flight path. The study keeps rotating in the finished grip until the recording ends.

## Straight → Tuck and Straight → Pike

In [forward tuck](http://127.0.0.1:5276/shapes.html#straight-tuck/forward?motion=study) and [forward pike](http://127.0.0.1:5276/shapes.html#straight-pike/forward?motion=study), choose **Chest first** to watch the chest come over the legs. In [backward tuck](http://127.0.0.1:5276/shapes.html#straight-tuck/backward?motion=study), **Knees first** brings the knees up toward the hands. In [backward pike](http://127.0.0.1:5276/shapes.html#straight-pike/backward?motion=study), **Legs first** sweeps the straight legs up while the torso stays long.

Toggle **Free Play** to compare the recorded game at the same tick. Press **D** to switch direction while keeping the shape, time, speed and camera. This works on either side of a comparison, including a copied [Free Play reference](http://127.0.0.1:5276/shapes.html#straight-pike/backward/15/0.1?motion=game). Outside a comparison, each direction still remembers its own take.

Press **T** or click **Halfway** for 50 ms into the tuck or 70 ms into the pike. The tuck closes in 100 ms. The pike takes 140 ms to keep the extended legs turning with the flip. The original Free Play recording reaches both grips in 100 ms. Its pike recording continues for another 40 ms with the grip held, so switching motion keeps the same time. The grip marker jumps to the first closed frame of the selected motion.

The studies use the incoming spin and the [rotation model](../rotation/body.js) to conserve angular momentum through the fold. The center follows Free Play’s flight and both motions finish in the same grip pose. Ordinary links still show the original recording. The playable preview uses the study's joint motion and brings the rotation speed back to the game's rate as the hands catch the legs.

## Review the backward takeoffs

Open [Straight](http://127.0.0.1:5276/shapes.html#takeoff-straight/backward) to inspect the arm sweep in profile. Press **Space** to replay from the lowest point of the bed. All four skills follow the [backward exit](contact-pose.js) through **frame 38**. Press **T** to jump to liftoff at **0 ms**. Use the bracket keys to move between skills. The first visit to another backward takeoff keeps the same press timing, speed and camera.

The arch builds as the bed rises and peaks as the toes leave the bed. The [fitted spine](../../web/visuals/positions.js) shares the 26° of extension across three joints, with 6° at the lower ribs, 8° at the chest and 12° between the chest and shoulders. The lumbar joint stays neutral and the hips retain 3.5° of extension at release. These are animation choices.

### Move the shape key

Open [Pike at frame 48](http://127.0.0.1:5276/shapes.html#takeoff-pike/backward/48/0.1/0,1.48,1.24). Drag **D** along the purple track. The orange playhead stays at +50 ms while the pose, rotation, thumbnails and grip marker update. Drag the filmstrip itself to change the frame.

- Press the purple track or Shift-click the filmstrip to place the key. Each step is 5 ms, from liftoff to +300 ms. With the key focused, use the arrow keys to move one tick or Shift and an arrow to move five. Double-click the key to reset it.
- In Free Play, holding **F** (straight), **D** (pike) or **S** (tuck) on the bed has the same effect as pressing on the first airborne tick. This is **Held · 0 ms**. For Twist, **↑** sets the first of two taps. Free Play queues taps on the bed for liftoff.
- The arch relaxes as the gymnast waits. A press continues from that posture. With D or S held, the first airborne sample starts the fold and the spine passes through neutral within 50 ms. The unprompted arch would take 235 ms to settle.
- Each take has a fixed duration. After reaching the shape, the athlete keeps rotating. Click the shape label to jump to the grip, straight position or half twist. **End** jumps to the last frame.

| Key at liftoff | Shape reached | What to look for |
| --- | --- | --- |
| [Straight](http://127.0.0.1:5276/shapes.html#takeoff-straight/backward/38/0.1/0,1.48,1.24) | 92 · +270 ms | The ribs settle as the arms sweep out and down into the saved straight line. |
| [Pike](http://127.0.0.1:5276/shapes.html#takeoff-pike/backward/38/0.1) | 100 · +310 ms | The straight legs sweep up as the hands pass outside and cradle the calves. |
| [Tuck](http://127.0.0.1:5276/shapes.html#takeoff-tuck/backward/38/0.1) | 87 · +245 ms | The knees rise toward the chest, then the hands close around the shins. |
| Twist with [straight arms](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/38/0.1?arms=straight) or [bent arms](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/38/0.1) | 88 · +250 ms | At the half twist the hands are by the thighs or together at the right shoulder. Both reach a full turn at frame 119 (+405 ms). |

[The airborne motion](takeoff-pose.js) continues the measured horizontal velocity of the last two exit frames and the vertical speed at release. For Straight, Pike and Tuck the [rotation model](../rotation/body.js) uses the fitted limb positions to conserve angular momentum about the somersault axis as the shape changes.

Pike and Tuck use the first airborne spin recorded in Free Play, before any shape boost, to set the angular momentum at release. The displayed turn blends from the last supported angular velocity over 70 ms. In profile, follow the shoulders and legs around the mass centre as the hips close. With D or S held, the hips stay forward of the centre through the grip. A late press can put the gymnast past inversion by the time the hands reach the legs.

### Compare backward twists

Switch between **Straight arms** and **Bent arms** without moving the frame, key or camera. Compare [the straight sweep](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/72/0.1/0.72,1.48,1.21?arms=straight) and [the diagonal pull](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/72/0.1/0.72,1.48,1.21) at the quarter turn. Watch the hands relative to the chest as the gymnast turns.

With ↑ queued, the gymnast starts turning on the first airborne tick. Look for 7° at [frame 43](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/43/0.1/0.72,1.48,1.21) and 17° at [frame 49](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/49/0.1/0.72,1.48,1.21). At [Eighth twist](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/61/0.1/0.72,1.48,1.21) both hands are still high and the upper back is arched. By **Quarter twist** the spine has straightened and both arms are sweeping down. The hands settle by the thighs or draw toward the right shoulder by **Half twist**. Drag ↑ later to start with less arch. Once the ribs have settled, a tap cannot make them arch again.

Scrub from the first eighth through the [half twist in profile](http://127.0.0.1:5276/shapes.html#takeoff-twist/backward/88/0.1/0,1.53,1.21). With bent arms the elbows stay apart as the hands pass the face. The upper back rounds slightly from the quarter to the half, bringing the chest forward while the hips and knees stay straight. The curve releases as the arms open. Switch to straight arms at the same frame to compare the longer body line.

The [recorder](motion.js) replays two half-turn taps through [Free Play](../../web/twist-flight.js). Their spacing is 150 ms for straight arms and 75 ms for bent arms on the simulation clock. Moving ↑ reruns the game at the new press time. Studio keeps the recorded yaw, pitch and spin. The visible twist follows how far the gymnast has flipped since the tap. It starts gently over the first 10 ms of flip travel and gains more twist per degree of flip as the arms close. Both rotations share a centered 50 ms average across the game's sudden flip speed change at 100 ms. Pitch blends from the exit for 70 ms. At the half twist, the angle and speed match the recording again. The stage, filmstrip, arm sweep and angle readout all follow the same turn. From the half turn onward, the game supplies the arm motion and its pull controls how much of the upper-back curve remains.

The 45°, 90°, 180° and 360° buttons jump to the first sample at or beyond each angle. With ↑ queued these are frames 61, 72, 88 and 119. The readout shows 45°, 92°, 181° and 360° because the game advances in 5 ms steps. The filmstrip keeps one second of flight visible as the key moves.

### Motion references

- Watch Dominic Clarke’s backward takeoffs at [0:31](https://www.youtube.com/watch?v=pnEy1AulLyw&t=31s) and [0:35](https://www.youtube.com/watch?v=pnEy1AulLyw&t=35s) in Tokyo, 2019. The hands stay apart as the shoulders turn and the elbows come down. These are visual references for the sweep. The 25 fps recording and the different skills limit timing comparisons.
- [Cathy Page on back somersaults](https://brentwood-trampoline.org/about-trampolining/trampoline-back-somersaults/) and [Jack Kelly on arm timing](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-arm-setting-2/) informed the balanced push and the time between extension and folding.
- In [the two 50 Hz sequences](../rotation/references.js) of [Wang Zisai](https://www.youtube.com/watch?v=TKDsaQGCKu8&t=501s) and [Yan Langyu](https://www.youtube.com/watch?v=TKDsaQGCKu8&t=971s), the marked folded interval starts about 220 ms after release. Each hand-marked event has roughly two frames of uncertainty. These timings give a scale for the fold.
- The [FIG trampoline code, section 13](https://www.gymnastics.sport/publicdir/rules/files/en_1.1%20-%20TRA%20Code%20of%20Points%202025-2028.pdf#page=13) informed the foot line, knee positions and grips.

## Review bed contact

Pick a study above the transition list. On a phone, tap the title. Press **D** to swap entries or exits. Each study keeps its own position and opens at **0.1×**. Select a label above the filmstrip to jump to that frame. The clock reads **0 ms** at full compression.

| Study | First frame | First contact | Last frame |
| --- | --- | --- | --- |
| [Blind entry](http://127.0.0.1:5276/shapes.html#entry/blind) | Prep start | 43 | 75 · Full compression |
| [Visible entry](http://127.0.0.1:5276/shapes.html#entry/visible) | Prep start | 43 | 77 · Full compression |
| [Forward exit](http://127.0.0.1:5276/shapes.html#exit/forward) | Full compression | — | 35 · Liftoff |
| [Backward exit](http://127.0.0.1:5276/shapes.html#exit/backward) | Full compression | — | 38 · Liftoff |

Entries open at first contact. First play starts 215 ms earlier, using the Double Mini open approach window to choose the cut. Free Play has no separate prep event.

### Blind entry

Open [the approach](http://127.0.0.1:5276/shapes.html#entry/blind/0/0.1) and press **Space**. Use **T** for [first contact](http://127.0.0.1:5276/shapes.html#entry/blind/43) and **End** for [maximum compression](http://127.0.0.1:5276/shapes.html#entry/blind/75). The side view cuts away the near rail to show both feet. Zoom in to follow the body.

[The entry](contact-pose.js) keeps the recorded turn, webbing and clock. It also supplies reference poses for the contact preview. The arms start rising first. The upper back begins to extend on frame 21, 110 ms before contact. The new joint beneath the shoulders shares this bend while the lower back stays neutral. The upper arms are 18° forward of vertical at contact. Over the next 160 ms the shoulders come over the hips and the arms finish reaching overhead.

The timing and angles are provisional. The approach adjusts the initial vertical speed to meet the bed with both soles flat. From contact onward, bed displacement drives the pose around the planted ankles. The recording and the game are unchanged.

### Visible entry

Open [visible entry](http://127.0.0.1:5276/shapes.html#entry/visible) to pause at first contact. Press **Space** to play the approach through compression.

The gymnast folds to 49° at the hips on [frame 35](http://127.0.0.1:5276/shapes.html#entry/visible/35), 40 ms before contact. The hips start opening as the backward somersault continues. At [frame 43](http://127.0.0.1:5276/shapes.html#entry/visible/43) the feet land flat, the torso leans about 40° forward, knee flexion peaks at 22° and the arms reach 26° below horizontal.

Rotation continues around the planted ankles as the bed sinks. The hips travel about 3 cm behind midfoot before settling back over the center of the feet. The knees straighten continuously. The next takeoff direction has no effect on this entry.

The arms build speed through early compression and ease into line with the torso. At [frame 65](http://127.0.0.1:5276/shapes.html#entry/visible/65), 110 ms after contact, the shoulders reach 180° with straight elbows and about 8° of hip flexion left. The arms stay open for the remaining 60 ms to [maximum compression](http://127.0.0.1:5276/shapes.html#entry/visible/77).

These are animation targets for an open single. For the timing, compare the linked landings of [Ivan Litvinovich](https://www.youtube.com/watch?v=MqtDLsPz0FI&t=27s), [Wang Zisai](https://www.youtube.com/watch?v=FuXheyUl8-k&t=34s) and [Yan Langyu](https://www.youtube.com/watch?v=dyvhCZYW1JY&t=51s) in the Paris final. The different camera angles and the trampoline surround limit precise measurements. Jack Kelly describes [the rise of the trunk and arms during compression](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-landing-1/) and [where the next takeoff begins](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-landing-2/).

### Exits

Open [Backward exit](http://127.0.0.1:5276/shapes.html#exit/backward/0/0.1) and press **Space**. The first frame is the end of the visible entry. The heels lift as the bed rises. The feet roll onto the toes and finish pointing at [liftoff](http://127.0.0.1:5276/shapes.html#exit/backward/38/0.1). The arms stay by the ears. The ribs open progressively from full compression, with the greatest bend just below the shoulders at toe-off. The lower back stays neutral while the body turns over the feet.

Use **D** to compare the [forward exit](http://127.0.0.1:5276/shapes.html#exit/forward/0/0.1) from the bottom of the blind entry. The arms sweep forward and down through [frame 35](http://127.0.0.1:5276/shapes.html#exit/forward/35/0.1). Press **T** for liftoff.

The angles are animation choices. The reference cues come from [Cathy Page on keeping the set balanced over the feet](https://brentwood-trampoline.org/about-trampolining/trampoline-back-somersaults/) and [Jack Kelly on arm timing and travel](https://brentwood-trampoline.org/about-trampolining/jack-kellys-back-to-basics-articles/jack-kelly-on-arm-setting-2/).

### Free Play inputs

Each example connects two jumps. Hold Space, press the flip arrow at 155 ms and release it at 565 ms. Leave shape and twist keys up. Charge the same arrow on the first descent and release it on rebound. The front single gives a blind entry and the back single a visible entry. An odd number of half twists would swap those classifications. The next flip direction is independent of the entry.

Each exit starts on the lowest frame of its matching recording. The two recordings keep their own incoming angle and bed travel. Free Play applies the same push technique in both directions and starts the next rotation at release. The contact and liftoff markers follow the visible gap between socks and webbing. The game confirms changes of phase over several ticks.

## Tune a visible entry

Choose **Visible entry → Tune entry** or open the [short back](http://127.0.0.1:5276/shapes.html#entry/visible?sample=short&time=220&start=62&limit=25). Compare Short, Center, Long and High layout. **Entry starts** jumps to the first eligible frame. Step back once to see what was keeping it out. **Copy frame link** saves the jump, settings and current view. **Free Play** sends the same inputs and settings to the playable preview. From there, pause and choose **Tune entry timing and angles** to return.

| Control | Default | What changes |
| --- | --- | --- |
| Time to contact | 220 ms | Wait until less than this much time remains before first touch on the moving bed. The first eligible tick is 215 ms with the default setting. |
| Start angle | 62° | Wait until the gymnast is closer than this to upright on the last turn. |
| Landing limit | 25° | Accept a visible feet landing up to this far from upright. Try 24° and 25° on Short. Blind feet landings keep the 23° limit. |

Holding tuck, pike or layout, or finishing a twist, delays entry. Once both thresholds are met, [the matcher](live-entry.js) chooses a key from the remaining turn, time and chest position. On [High layout](http://127.0.0.1:5276/shapes.html#entry/visible/69/0.1?sample=layout&time=220&start=62&limit=25), step forward from the last held frame to see a late match. A new shape interrupts the entry. You can keep **A** or **Set** held through touchdown and the next bounce.

Step through [Long with an 80 ms window](http://127.0.0.1:5276/shapes.html#entry/visible/97/0.1?sample=long&time=80&start=62&limit=25). The gymnast is already 5° past upright at frame 97 and continues backward until the feet load the bed. At 29.1° over, the same approach falls with a 25° landing limit and lands with a 30° limit.

## Play the Free Play preview

Run `npm run shapes` and open [the practice floor](http://127.0.0.1:5276/contact.html). Press **Space** or touch **Jump** to take over from any demo. **End demo** returns to your own session. Use **1×** to slow a demo to half speed. Switch between **Original** and **Studio** to compare motion on the same bounce.

Releasing a flip arrow starts a normal flip. Hold **A** or the **Set** pad to turn with the arms up. You can also go straight into tuck (**S**), pike (**D**) or layout (**F**).

With **Studio** selected, hold **S** or **D** through takeoff, or switch to either grip from **A** or **F**. The chest leads a front. In a back tuck the knees rise first, and in a back pike the straight legs sweep up together. From takeoff or Set the arms have farther to travel, so allow 180 ms for tuck and 230 ms for pike. From layout the same grips take 100 ms and 140 ms. Keep holding **A** and release the grip to open back into Set.

On late pulls and low bounces the reach yields to the landing. The preview keeps the original flight, scoring and input timing. Saved runs remember which motion was available when you played. Older files keep their original motion.

A full Set takes 100 ms of game time, about 137 ms at the default speed. It turns 20% faster than the arrow alone. Pulling into tuck or pike after a full Set gives the same speed as pulling from layout. Pull early and you earn part of the bonus. Wait longer and you spend more of the jump turning slowly. Switching to layout gives normal layout speed. Releasing Set on its own slows the flip.

- [**Watch shapes**](http://127.0.0.1:5276/contact.html?demo=shapes) connects double back pike (**D**), double back tuck (**S**), double back layout (**F**) and a full twist. Both exit directions feed the first shape from the actual push. A late back release builds a smaller arch over the remaining push.
- [**Forward set**](http://127.0.0.1:5276/contact.html?demo=set) shows a single front. Facing right, hold **Space**, wait about a quarter second, then hold **→** for about 480 ms. Release **→** on the bed and hold **A** through the rebound. The chest leads the turn over the planted foot. The ankle finishes pointing during the first 100 ms of flight. The hips stay long as the chest and neck straighten over 160 ms. The arms stay forward until you reach for tuck or pike. The separate forward exit study keeps its original bent pose for comparison. Use **Watch sequence** to replay it. The original `?demo=exit` link still works.
- [**Triff**](http://127.0.0.1:5276/contact.html?demo=triff) builds height on two bounces. Hold **A** for the backward arch. Tap **↑**, change to **S**, then release **S** and tap **↑** again. An early twist carries the part of the set you have completed into the wrap. Together the set and first wrap use one impulse. Older downloads replay with their original Exit speed and timing.
- [**Twists**](http://127.0.0.1:5276/contact.html?demo=twist) shows two backward full twists. The first queues two quick taps on the bed for bent arms. The second spaces the taps out on the rise for straight arms. Both briefly hold layout to finish the flip.
- Compare [front → back → back](http://127.0.0.1:5276/contact.html?demo=contact), [under-rotated back](http://127.0.0.1:5276/contact.html?demo=under) and [over-rotated back](http://127.0.0.1:5276/contact.html?demo=over). All demos use ordinary key presses.
- To try it facing right, hold **Space**, charge **←** and release it on the bed. Tap **↑** once for a half or twice for a full. Taps less than 175 ms apart draw the elbows in. Hold **F** briefly after the taps if the flip needs more rotation. Press **R** to recenter.
- [The live twist](live-twist.js) uses the first accepted half twist from an overhead backward takeoff. A private copy follows the player's actual flip through the half turn. Studio and the preview use the same rotation curve and arm sweep. The live elbow pull responds to later taps. The game still controls the number of turns, landing and score.
- [The renderer](free-play.js) follows the actual bed to maximum compression and liftoff. The accepted arrow and the facing at touchdown determine the exit. A late input has less time to build a set. The pose blends into the airborne clip while the controller keeps the flight path and spin. In a committed back, the last 2.8° of the toe point ease out over the first 14 ms of flight. The shorter studio recording shows the full point on its last frame.
- Both comparison modes use the same experimental damping for horizontal travel on feet. It can change off-center landings. Preview run files record this setting for replay. The contact page has no ranked play or badge awards. The ordinary game uses its existing travel rules.

## Review a Free Play run

1. Play in the [contact preview](http://127.0.0.1:5276/contact.html). After a shift, press **V** or choose **Pause → Review run**. After a miss you can also tap **Review**. The current attempt pauses. Use **Back → Resume** to return to it. If you already retried, check **Review last run** in the pause menu.
2. The latest landing opens in close-up. **Landing 13** means the contact between jumps 13 and 14. The shaded band runs from the recorded contact to takeoff. Select either label to jump there, choose another landing with **[ / ]**, or select **Full run** for the whole flight. **B** switches the close-up on or off.
3. **← / →** move one frame at a time. Hold **Shift** for ten. **Space** starts and pauses playback, **L** toggles looping, and **Home / End** jump to the edges of the interval. On a phone use the frame buttons or drag the timeline.
4. Tap the exact spot on the picture, or use **M** to flag the frame without a pin. Type a note and press **Enter** to return to stepping. Mark both sides of a jump if it helps. **Marks** lists the frames and lets you revisit them.
5. **Save review** downloads one JSONL file. Attach it to the report. **Pause → Open JSONL** loads it in another copy of the preview. The file opens on the selected mark, or the first mark if you moved on. A plain **Download JSONL** contains the inputs without the screen history or notes.

**As played** redraws the poses and bed surface from the most recent 2,400 rendered frames, plus any older frames you marked. Playback follows the measured time between draws, including a hitch or two draws on the same tick. It skips time in the pause menu. You can reframe and zoom the picture. The capture contains no screen pixels, microphone audio or unrelated keystrokes. Review data stays in memory until you save it or leave the page.

**5 ms steps** replays the accepted controls with the current build, including the time of short taps within a tick. It covers the whole run. This is also how [the example](http://127.0.0.1:5276/contact.html?review=example) and older JSONL files open. To investigate a hitch, compare adjacent frames in **As played** with the same moment in **5 ms steps**. Note whether the shift appears in one view or both.

**Center of mass** (or **C**) shows the measured body center in mint. The white ring marks the simulated position. Its dashed trail connects the previous 200 ms of samples in the selected view. The two numbers show how far the body is from the ring in centimeters. Positive x is right and positive y is up. The two centers can separate while the feet are planted. After release they should travel together as gravity slows the rise. [Open the example just after takeoff](http://127.0.0.1:5276/contact.html?review=example&mass=1) and step with ← or →.

Studio reviews from rules version 4 keep their original airborne flip timing. Saving a review preserves that version. New attempts still use the current release window.

## Review a position

Choose a direction and a transition on the left. On a phone, choose the direction above the scene and tap the title to change transitions. Drag the gymnast to orbit the camera. Pinch or scroll to zoom. Double-click the scene to reset the view.

**Forward** and **Backward** each have 18 takes. Switching pauses playback. During a fold comparison it keeps the same transition and frame. Otherwise it brings back the last transition you viewed in that direction. Each take keeps its own frame, speed, loop setting and camera until the page reloads. For example, leave Forward on Takeoff → Tuck at liftoff, then watch Backward on Twist → Pike. Press **D** to return to liftoff. A shared link opens the specified position directly. Old comparison links open their Forward frame. Older links that included a version open the current motion at the linked frame, speed and camera.

- **Space** plays or pauses. The initial view is paused during the transition. First play runs from the beginning. Bed studies, backward takeoffs and fold comparisons from Set or Straight open at 0.1×. Other transitions open at 1×. Changing the speed keeps the same frames.
- **← / →** step one game tick (5 ms of simulated time). Drag anywhere on the filmstrip to scrub. **Home / End** select the first or last frame. **T** jumps to first contact on entries and liftoff on exits and takeoffs. In fold comparisons it jumps halfway into the fold.
- **D** switches directions. **L** toggles looping. The bracket keys change transitions within the current direction. **C** cycles the camera. **H** hides or restores the controls. On a phone, tap the scene to play or pause while the controls are hidden. **?** lists shortcuts.
- **Copy frame link** includes the transition, direction, frame, gymnast, speed, camera, press timing, twist arm position and fold motion. For example, `#takeoff-pike/backward/68/0.1?key=75` opens frame 68 with D pressed 75 ms after liftoff. Local links need the same server. A link points to the motion in the build that opens it.

## How Free Play supplies the reference frames

[The recorder](motion.js) starts a fresh [Free Play controller](../../web/practice-mode.js) with the same measuring rig, saved clips, physics and display path as [the web game](../../web/practice.js). A take is one repeatable set of player inputs. Different charges, input times or entry bounces in the game can produce other motions.

1. Hold Space and the flip arrow from the initial drop. Release the arrow at the first confirmed rebound. Right starts a forward flip and Left a backward flip.
2. For Straight, Pike or Tuck, hold the corresponding layout or shape key before liftoff. For a midair change, switch keys once the first position is on screen.
3. Twist uses two airborne half-turn taps 75 ms apart on the simulation clock. The midpoint of the actual full twist is the shared wrapped position. On exit, Free Play decides when the next shape can begin.

A takeoff starts at the lowest recorded body position on the bed. A midair clip starts in the requested source shape. Every Free Play filmstrip and playback sample comes from a [display tick](../../web/visuals/spring-frame.js). The viewer follows the athlete with a separate camera and a dark backdrop. Timing, body angles, twist, rotation and bed travel come from the game. Saved browser edits cannot override them.

The viewer is read-only. Use `recordings(saved)(id, direction).frames[index]` for ordinary source samples. The [held exit](set-fold.js) needs the selected athlete’s live fit, so use `workspaces(recordings(saved), athlete).resolve({id, direction, motion: 'game'}).frames[index]` for the Set reference. Omit `motion` for the default Studio view. The four bed studies, four backward takeoffs and Set transitions use their own motion. Other transitions default to the recording. Pass `motion: 'study'` to preview the [fold studies](straight-fold.js) from Straight or Set.

The source poses live in [design/poses](../../design/poses), authored paths in [transition](../../transition), and contact and twist presentation in [web/visuals](../../web/visuals). A change to a shared source may affect several paths. Check the neighboring takes as well as the requested frame when refining one.

## Build and check

- `npm run build:shapes` creates the self-contained `dist/shapes.html`. Open it offline or use `npm run build:site` and `npm run preview` for the unlisted [site route](http://127.0.0.1:5280/shapes.html).
- `npm run build:contact` rebuilds just `dist/contact.html`. Keep both HTML files together to move between the editor and Free Play offline. Run `npm run check:shapes -- --desktop --play` after building both pages to check the live comparison, demos, entry editor and keyboard and touch controls.
- `node --test studies/shapes/*.test.mjs` checks all source recordings against keyboard replays and tests the edited contacts and takeoffs on both gymnasts. Add `--import ./engine/enable.mjs` before `--test` to use the browser's WebAssembly backend.
- The Free Play tests mix short taps and overlapping holds, skip draws, then replay the saved inputs. Eight seeds run by default. For a longer pass, run `SHAPE_FUZZ_COUNT=1000 node --import ./engine/enable.mjs --test --test-name-pattern='seeded Free Play' studies/shapes/free-play.test.mjs`. To repeat a failure, set `SHAPE_FUZZ_START` to the reported seed and `SHAPE_FUZZ_COUNT` to `1`.
- For browser checks, install Playwright with `npm install --no-save playwright-core` and `npx playwright-core install chromium`. Run `npm run build:shapes` followed by `npm run check:shapes`. This also draws the live game and compares 17 joint transforms and bed depth against the recorded source frames for both gymnasts. `PLAYWRIGHT_PATH` and `CHROMIUM_PATH` can point to an existing module and browser. Set `SHAPE_SCREENSHOTS` to a directory for screenshots.

The UI uses local [shadcn/ui components](ui/index.jsx) adapted from the New York registry with Radix primitives and Lucide icons. The separate build keeps those dependencies out of gameplay.
